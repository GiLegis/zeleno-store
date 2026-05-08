import { hubspotRequest } from '../lib/hubspot.js';
import {
  HUBSPOT_WALLET_PROPERTY,
  HUBSPOT_PASSWORD_PROPERTY,
  HUBSPOT_REFERRAL_LINK_PROPERTY,
  HUBSPOT_RESET_TOKEN_PROPERTY,
  HUBSPOT_RESET_EXPIRES_PROPERTY,
  CONTACT_CPF_PROPERTIES
} from '../config/constants.js';
import { hashPassword } from '../lib/crypto.js';
import {
  normalizeCpf,
  normalizeEmail,
  formatCpfHubSpot,
  formatPhoneHubSpot,
  splitFullName
} from '../lib/normalizers.js';
import { parseMoney } from '../lib/normalizers.js';

export async function getContactByEmail(email) {
  const propertiesQuery = [
    'firstname',
    'lastname',
    'email',
    'lifecyclestage',
    'hubspot_owner_id',
    HUBSPOT_WALLET_PROPERTY,
    HUBSPOT_PASSWORD_PROPERTY,
    HUBSPOT_REFERRAL_LINK_PROPERTY,
    HUBSPOT_RESET_TOKEN_PROPERTY,
    HUBSPOT_RESET_EXPIRES_PROPERTY,
    ...CONTACT_CPF_PROPERTIES
  ]
    .map((prop) => `properties=${encodeURIComponent(prop)}`)
    .join('&');

  return hubspotRequest(
    `/crm/v3/objects/contacts/${encodeURIComponent(email)}?idProperty=email&${propertiesQuery}`
  );
}

export async function searchContactByProperty(propertyName, value) {
  const data = await hubspotRequest('/crm/v3/objects/contacts/search', {
    method: 'POST',
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName, operator: 'EQ', value }] }],
      properties: [
        'firstname', 'lastname', 'email', 'cpf_',
        'hs_whatsapp_phone_number', 'phone',
        'address', 'n_residencia', 'bairro', 'complemento',
        'city', 'uf_', 'zip'
      ],
      limit: 1
    })
  });
  return data.results?.[0] || null;
}

export function extractContactCpf(contact) {
  const properties = contact?.properties || {};
  for (const propertyName of CONTACT_CPF_PROPERTIES) {
    const value = properties[propertyName];
    if (normalizeCpf(value)) return normalizeCpf(value);
  }
  return '';
}

export function extractContactWallet(contact) {
  const rawValue = contact?.properties?.[HUBSPOT_WALLET_PROPERTY];
  const saldoNumerico = parseMoney(rawValue);
  return {
    saldo: saldoNumerico ?? 0,
    valor: saldoNumerico ?? 0,
    saldo_loja: saldoNumerico ?? 0,
    bruto: rawValue || ''
  };
}

export async function createOrUpdateContactFromCadastro(payload) {
  const nomeCompleto = String(payload.nome || payload.nomeCompleto || '').trim();
  const email = normalizeEmail(payload.email);
  const cpf = formatCpfHubSpot(payload.cpf);
  const celular = formatPhoneHubSpot(payload.celular || payload.telefone || payload.whatsapp);
  const { firstname, lastname } = splitFullName(nomeCompleto);

  const properties = {
    firstname,
    lastname,
    email,
    cpf_: cpf,
    [HUBSPOT_PASSWORD_PROPERTY]: hashPassword(payload.senha),
    ...(celular ? { hs_whatsapp_phone_number: celular, phone: celular } : {}),
    address: payload.logradouro || payload.endereco || '',
    n_residencia: payload.numero || '',
    bairro: payload.bairro || '',
    complemento: payload.complemento || '',
    city: payload.cidade || '',
    uf_: String(payload.uf || '').toUpperCase(),
    zip: String(payload.cep || '').replace(/\D/g, ''),
    lifecyclestage: 'lead'
  };

  Object.keys(properties).forEach((key) => {
    if (properties[key] === undefined || properties[key] === null || properties[key] === '') {
      delete properties[key];
    }
  });

  let contact = null;
  try {
    contact = await getContactByEmail(email);
  } catch {
    contact = null;
  }

  if (!contact && cpf) {
    contact = await searchContactByProperty('cpf_', cpf);
  }

  if (contact?.id) {
    const updated = await hubspotRequest(`/crm/v3/objects/contacts/${contact.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties })
    });
    return { action: 'updated', contact: updated };
  }

  const created = await hubspotRequest('/crm/v3/objects/contacts', {
    method: 'POST',
    body: JSON.stringify({ properties })
  });
  return { action: 'created', contact: created };
}

export async function updateContactProperty(contactId, properties) {
  return hubspotRequest(`/crm/v3/objects/contacts/${contactId}`, {
    method: 'PATCH',
    body: JSON.stringify({ properties })
  });
}
