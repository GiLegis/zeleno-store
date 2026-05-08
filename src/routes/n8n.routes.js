import { Router } from 'express';
import { requireN8nAuth } from '../middleware/auth.js';
import { hubspotRequest } from '../lib/hubspot.js';
import { getContactByEmail, extractContactWallet, extractContactCpf } from '../services/contacts.js';
import { HUBSPOT_WALLET_PROPERTY } from '../config/constants.js';
import { logger, maskCpf } from '../lib/logger.js';

const router = Router();

router.get('/api/n8n/contato', requireN8nAuth, async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Parametro email obrigatorio' });
    }
    const contact = await getContactByEmail(email);
    const wallet = extractContactWallet(contact);
    const cpf = extractContactCpf(contact);

    return res.json({
      success: true,
      contato: {
        id: contact.id,
        nome: `${contact.properties?.firstname || ''} ${contact.properties?.lastname || ''}`.trim(),
        email: contact.properties?.email || email,
        cpf, // necessario pro n8n - retorno autorizado por API key
        cpfMascarado: maskCpf(cpf),
        saldo_loja: wallet.saldo_loja
      }
    });
  } catch (err) {
    logger.error({ err: err.message }, '[n8n/contato] erro');
    return res.status(500).json({ success: false, message: 'Erro ao buscar contato' });
  }
});

router.patch('/api/n8n/contato/:contactId/saldo', requireN8nAuth, async (req, res) => {
  try {
    const { contactId } = req.params;
    const { saldo_loja } = req.body;

    if (saldo_loja == null || isNaN(Number(saldo_loja))) {
      return res.status(400).json({ success: false, message: 'saldo_loja deve ser um numero' });
    }

    await hubspotRequest(`/crm/v3/objects/contacts/${contactId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        properties: { [HUBSPOT_WALLET_PROPERTY]: String(saldo_loja) }
      })
    });

    return res.json({ success: true, contactId, saldo_loja: Number(saldo_loja) });
  } catch (err) {
    logger.error({ err: err.message }, '[n8n/saldo] erro');
    return res.status(500).json({ success: false, message: 'Erro ao atualizar saldo' });
  }
});

export default router;
