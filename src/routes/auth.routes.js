import { Router } from 'express';
import {
  schemaLogin,
  schemaSenhaEsqueci,
  schemaSenhaRedefinir,
  schemaCadastro,
  isValidEmail,
  isValidCpf,
  isValidPassword
} from '../lib/validators.js';
import { validateBody } from '../middleware/validate.js';
import { requireSession } from '../middleware/auth.js';
import { authLimiter, resetSenhaLimiter } from '../middleware/security.js';
import {
  getContactByEmail,
  extractContactCpf,
  extractContactWallet,
  createOrUpdateContactFromCadastro,
  updateContactProperty
} from '../services/contacts.js';
import { getDealsDetailedForContact, getAuthorizedLineItemNamesForEmail } from '../services/deals.js';
import { createSession, destroySession } from '../services/sessions.js';
import {
  hashPassword,
  verifyPassword,
  generateResetToken,
  hashResetToken
} from '../lib/crypto.js';
import {
  HUBSPOT_PASSWORD_PROPERTY,
  HUBSPOT_RESET_TOKEN_PROPERTY,
  HUBSPOT_RESET_EXPIRES_PROPERTY,
  HUBSPOT_REFERRAL_LINK_PROPERTY,
  PASSWORD_RESET_TTL_MIN
} from '../config/constants.js';
import { env } from '../config/env.js';
import { normalizeEmail, normalizeCpf, normalizeProductName, uniqueStrings } from '../lib/normalizers.js';
import { enviarEmailResetSenha } from '../services/notifications.js';
import { logger, maskEmail } from '../lib/logger.js';
import { supabase } from '../lib/supabase.js';
import crypto from 'crypto';

const router = Router();

function emailHash(email) {
  return crypto.createHash('sha256').update(String(email || '').toLowerCase()).digest('hex');
}

function clientIp(req) {
  return req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
}

async function logAudit(eventType, { contactId, email, sessionId, ip, ua, metadata } = {}) {
  const client = supabase();
  if (!client) return;
  client.from('audit_log').insert({
    event_type: eventType,
    contact_id: contactId || null,
    email_hash: email ? emailHash(email) : null,
    session_id: sessionId || null,
    ip_address: ip || null,
    user_agent: ua || null,
    metadata: metadata || {}
  }).then(() => {}).then(null, (err) => logger.warn({ err: err.message }, '[audit] insert falhou'));
}

// === Reset de senha ===

router.post('/api/senha/esqueci', resetSenhaLimiter, validateBody(schemaSenhaEsqueci), async (req, res) => {
  const email = normalizeEmail(req.validated.email);

  // Sempre retorna 200 (anti-enumeracao de emails)
  const respostaGenerica = {
    success: true,
    message: 'Se este e-mail estiver cadastrado, enviaremos as instrucoes de redefinicao.'
  };

  try {
    const contact = await getContactByEmail(email).catch(() => null);
    if (!contact) {
      logAudit('senha_reset_request_email_inexistente', { email, ip: clientIp(req), ua: req.headers['user-agent'] });
      return res.json(respostaGenerica);
    }

    const token = generateResetToken();
    const tokenHash = hashResetToken(token);
    const expiraEm = new Date(Date.now() + PASSWORD_RESET_TTL_MIN * 60 * 1000).toISOString();

    await updateContactProperty(contact.id, {
      [HUBSPOT_RESET_TOKEN_PROPERTY]: tokenHash,
      [HUBSPOT_RESET_EXPIRES_PROPERTY]: expiraEm
    });

    const link = `${env.FRONTEND_URL}/reset-senha?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
    await enviarEmailResetSenha(email, link);

    logAudit('senha_reset_request', { contactId: contact.id, email, ip: clientIp(req), ua: req.headers['user-agent'] });
    return res.json(respostaGenerica);
  } catch (err) {
    logger.error({ err: err.message, email: maskEmail(email) }, '[senha-esqueci] erro');
    return res.json(respostaGenerica);
  }
});

router.post('/api/senha/redefinir', resetSenhaLimiter, validateBody(schemaSenhaRedefinir), async (req, res) => {
  const { email: emailRaw, token, novaSenha, confirmarSenha } = req.validated;
  const email = normalizeEmail(emailRaw);

  if (!isValidPassword(novaSenha)) {
    return res.status(400).json({
      success: false,
      message: 'A senha precisa ter no minimo 8 caracteres, 1 letra e 1 numero.'
    });
  }
  if (confirmarSenha && novaSenha !== confirmarSenha) {
    return res.status(400).json({ success: false, message: 'As senhas nao coincidem.' });
  }

  try {
    const contact = await getContactByEmail(email).catch(() => null);
    if (!contact) {
      return res.status(400).json({ success: false, message: 'Token invalido ou expirado.' });
    }

    const tokenSalvo = contact.properties?.[HUBSPOT_RESET_TOKEN_PROPERTY] || '';
    const expira = contact.properties?.[HUBSPOT_RESET_EXPIRES_PROPERTY] || '';
    const tokenHash = hashResetToken(token);

    if (!tokenSalvo || tokenHash !== tokenSalvo) {
      return res.status(400).json({ success: false, message: 'Token invalido ou expirado.' });
    }
    if (!expira || new Date(expira).getTime() < Date.now()) {
      return res.status(400).json({ success: false, message: 'Token expirado. Solicite uma nova redefinicao.' });
    }

    await updateContactProperty(contact.id, {
      [HUBSPOT_PASSWORD_PROPERTY]: hashPassword(novaSenha),
      [HUBSPOT_RESET_TOKEN_PROPERTY]: '',
      [HUBSPOT_RESET_EXPIRES_PROPERTY]: ''
    });

    logAudit('senha_redefinida', { contactId: contact.id, email, ip: clientIp(req), ua: req.headers['user-agent'] });
    return res.json({ success: true, message: 'Senha redefinida com sucesso.' });
  } catch (err) {
    logger.error({ err: err.message }, '[senha-redefinir] erro');
    return res.status(500).json({ success: false, message: 'Erro ao redefinir senha.' });
  }
});

// === Login ===

router.post('/api/login', authLimiter, validateBody(schemaLogin), async (req, res) => {
  const { email: emailRaw, senha } = req.validated;
  const email = normalizeEmail(emailRaw);
  const ip = clientIp(req);
  const ua = req.headers['user-agent'];

  try {
    const contact = await getContactByEmail(email).catch(() => null);

    if (!contact) {
      logAudit('login_fail_email_inexistente', { email, ip, ua });
      return res.status(404).json({ success: false, message: 'Email ou senha invalidos' });
    }

    const lifecycleStage = String(contact.properties?.lifecyclestage || '').toLowerCase();
    if (lifecycleStage !== 'customer') {
      return res.status(403).json({
        success: false,
        redirectCadastro: true,
        cadastroPendente: true,
        message: 'Finalize seu cadastro para acessar a loja.'
      });
    }

    const senhaHashSalva = contact.properties?.[HUBSPOT_PASSWORD_PROPERTY];
    const cpfHubSpot = extractContactCpf(contact);
    const senhaDigitadaCpf = normalizeCpf(senha);

    const okSenha = senhaHashSalva && verifyPassword(senha, senhaHashSalva);
    const okCpf = cpfHubSpot && senhaDigitadaCpf === cpfHubSpot;

    if (!okSenha && !okCpf) {
      logAudit('login_fail_credenciais', { contactId: contact.id, email, ip, ua });
      return res.status(401).json({ success: false, message: 'Email ou senha invalidos' });
    }

    let allowedLineItems = [];
    let dealHistory = [];

    try {
      allowedLineItems = await getAuthorizedLineItemNamesForEmail(email, contact.id);
    } catch (err) {
      logger.warn({ err: err.message }, '[login] allowedLineItems falhou');
    }

    try {
      dealHistory = await getDealsDetailedForContact(contact.id);
    } catch (err) {
      logger.warn({ err: err.message }, '[login] dealHistory falhou');
    }

    const wallet = extractContactWallet(contact);
    const purchaseHistoryNames = uniqueStrings(
      dealHistory.flatMap((d) => d.itens.map((i) => normalizeProductName(i.nome)))
    );

    const { token } = await createSession({
      email,
      contactId: contact.id,
      contactName: `${contact.properties?.firstname || ''} ${contact.properties?.lastname || ''}`.trim(),
      hubspotOwnerId: contact.properties?.hubspot_owner_id || '',
      payload: {
        allowedLineItems,
        dealHistory,
        purchaseHistoryNames,
        carteira: wallet,
        saldo_loja: wallet.saldo_loja
      },
      ipAddress: ip,
      userAgent: ua
    });

    return res.json({
      success: true,
      token,
      whatsappNumber: env.WHATSAPP_NUMBER,
      cliente: {
        nome: `${contact.properties?.firstname || ''} ${contact.properties?.lastname || ''}`.trim() || email,
        email: contact.properties?.email || email,
        saldo_loja: wallet.saldo_loja,
        link_para_indicar: contact.properties?.[HUBSPOT_REFERRAL_LINK_PROPERTY] || ''
      },
      carteira: wallet,
      saldo_loja: wallet.saldo_loja,
      areaCliente: {
        ultimoPedido: dealHistory[0] || null,
        historico: dealHistory,
        carteira: { ...wallet, link_para_indicar: contact.properties?.[HUBSPOT_REFERRAL_LINK_PROPERTY] || '' },
        saldo_loja: wallet.saldo_loja,
        link_para_indicar: contact.properties?.[HUBSPOT_REFERRAL_LINK_PROPERTY] || ''
      }
    });
  } catch (err) {
    logger.error({ err: err.message, email: maskEmail(email) }, '[login] erro');
    return res.status(500).json({ success: false, message: 'Erro ao validar login' });
  }
});

router.post('/api/logout', requireSession, async (req, res) => {
  await destroySession(req.sessionToken);
  logAudit('logout', { contactId: req.session.contactId, ip: clientIp(req), ua: req.headers['user-agent'] });
  return res.json({ success: true });
});

// === Cadastro ===

router.post('/api/cadastro', authLimiter, validateBody(schemaCadastro), async (req, res) => {
  const payload = req.validated;

  if (!isValidEmail(payload.email)) {
    return res.status(400).json({ success: false, message: 'E-mail invalido.' });
  }
  if (!isValidCpf(payload.cpf)) {
    return res.status(400).json({ success: false, message: 'CPF invalido.' });
  }
  if (!isValidPassword(payload.senha)) {
    return res.status(400).json({
      success: false,
      message: 'A senha precisa ter no minimo 8 caracteres, 1 letra e 1 numero.'
    });
  }
  if (payload.senha !== payload.confirmarSenha) {
    return res.status(400).json({ success: false, message: 'As senhas nao coincidem.' });
  }
  const aceite = payload.aceiteTermos;
  const aceitouTermos = aceite === true || aceite === 'true' || aceite === 'on' || aceite === '1';
  if (!aceitouTermos) {
    return res.status(400).json({
      success: false,
      message: 'Voce precisa aceitar os termos de uso e politica de privacidade.'
    });
  }

  try {
    const result = await createOrUpdateContactFromCadastro(payload);
    logAudit('cadastro', {
      contactId: result.contact?.id,
      email: payload.email,
      ip: clientIp(req),
      ua: req.headers['user-agent'],
      metadata: { action: result.action }
    });
    return res.json({
      success: true,
      message: result.action === 'created' ? 'Cadastro criado com sucesso.' : 'Cadastro atualizado com sucesso.',
      action: result.action,
      contactId: result.contact.id
    });
  } catch (err) {
    logger.error({ err: err.message }, '[cadastro] erro');
    return res.status(500).json({ success: false, message: 'Erro ao criar cadastro.' });
  }
});

// === Area do cliente ===

router.get('/api/area-cliente', requireSession, async (req, res) => {
  try {
    const session = req.session;
    let dealHistory = session.dealHistory || [];

    if (!dealHistory.length && session.contactId) {
      dealHistory = await getDealsDetailedForContact(session.contactId).catch(() => []);
    }

    return res.json({
      success: true,
      whatsappNumber: env.WHATSAPP_NUMBER,
      cliente: {
        nome: session.contactName || session.email,
        email: session.email,
        saldo_loja: session.saldo_loja || 0
      },
      carteira: session.carteira || {
        saldo: session.saldo_loja || 0,
        valor: session.saldo_loja || 0,
        saldo_loja: session.saldo_loja || 0,
        bruto: ''
      },
      saldo_loja: session.saldo_loja || 0,
      ultimoPedido: dealHistory[0] || null,
      historico: dealHistory
    });
  } catch (err) {
    logger.error({ err: err.message }, '[area-cliente] erro');
    return res.status(500).json({ success: false, message: 'Erro ao buscar area do cliente' });
  }
});

export default router;
