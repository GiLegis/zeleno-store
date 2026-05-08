import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { requireSession } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { schemaUploadDocumento } from '../lib/validators.js';
import { appsScriptRequest } from '../lib/appsScript.js';
import { env } from '../config/env.js';
import { DOCUMENT_COLUMN_MAP, FILE_UPLOAD_MAX_MB } from '../config/constants.js';
import { notifyN8n } from '../services/notifications.js';
import { logger } from '../lib/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = process.env.VERCEL
  ? '/tmp/uploads/documentos'
  : path.resolve(__dirname, '..', '..', 'public', 'uploads', 'documentos');

if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_MIMES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/heic',
  'application/pdf'
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 6);
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: FILE_UPLOAD_MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error(`Tipo de arquivo nao permitido: ${file.mimetype}`));
    }
    cb(null, true);
  }
});

const router = Router();

async function saveDocumentStatusToSheet(email, tipo, status, observacao) {
  return appsScriptRequest({
    action: 'saveDocumentStatus',
    secret: env.APPS_SCRIPT_SYNC_SECRET,
    email,
    tipo,
    status,
    observacao: observacao || ''
  });
}

router.post('/api/documentos', requireSession, validateBody(schemaUploadDocumento), async (req, res) => {
  try {
    const { tipo, cliente, email, arquivoNome, mimeType, arquivoBase64 } = req.validated;

    if (!ALLOWED_MIMES.has(mimeType)) {
      return res.status(400).json({ success: false, message: 'Tipo de arquivo nao permitido' });
    }

    // Limita tamanho base64 (~ 1.37x do binario)
    const maxBase64 = FILE_UPLOAD_MAX_MB * 1024 * 1024 * 1.4;
    if (arquivoBase64.length > maxBase64) {
      return res.status(413).json({ success: false, message: `Arquivo excede ${FILE_UPLOAD_MAX_MB}MB` });
    }

    const result = await appsScriptRequest({
      action: 'uploadDocumento',
      secret: env.APPS_SCRIPT_SYNC_SECRET,
      tipo,
      cliente: cliente || req.session.contactName || req.session.email,
      email: email || req.session.email,
      arquivoNome,
      mimeType,
      arquivoBase64
    });

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: result.message || 'Apps Script recusou o documento'
      });
    }

    await saveDocumentStatusToSheet(req.session.email, tipo, 'pendente', '').catch(() => {});

    notifyN8n('doc.uploaded', {
      hubspot_id: req.session.contactId,
      email: req.session.email,
      tipo
    });

    return res.json(result);
  } catch (err) {
    logger.error({ err: err.message }, '[documentos] erro');
    return res.status(500).json({ success: false, message: 'Erro ao salvar documento' });
  }
});

router.post('/api/documentacao/upload', requireSession, upload.single('documento'), async (req, res) => {
  try {
    const { tipo } = req.body;
    if (!DOCUMENT_COLUMN_MAP[tipo]) {
      return res.status(400).json({ success: false, message: 'Tipo de documento invalido' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Arquivo nao recebido' });
    }

    const fileUrl = `/uploads/documentos/${req.file.filename}`;
    const result = await appsScriptRequest({
      action: 'uploadDocumentoFile',
      secret: env.APPS_SCRIPT_SYNC_SECRET,
      tipo,
      coluna: DOCUMENT_COLUMN_MAP[tipo],
      cliente: req.session.contactName || req.session.email,
      email: req.session.email,
      arquivo: fileUrl
    });

    return res.json({
      success: true,
      tipo,
      coluna: DOCUMENT_COLUMN_MAP[tipo],
      arquivo: fileUrl,
      planilha: result
    });
  } catch (err) {
    logger.error({ err: err.message }, '[documentacao/upload] erro');
    return res.status(500).json({ success: false, message: 'Erro ao enviar documentacao' });
  }
});

export default router;
