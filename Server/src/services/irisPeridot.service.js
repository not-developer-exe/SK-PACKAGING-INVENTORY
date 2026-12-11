const DEFAULT_BASE_URL = 'https://taxpayer.irisgst.com';

function getHeaders() {
  const headers = { Accept: 'application/json' };
  const rawHeaders = String(process.env.IRIS_API_HEADERS_JSON || '').trim();

  if (rawHeaders) {
    let parsed;
    try {
      parsed = JSON.parse(rawHeaders);
    } catch {
      throw Object.assign(new Error('IRIS_API_HEADERS_JSON must contain a valid JSON object of HTTP headers.'), { statusCode: 503 });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw Object.assign(new Error('IRIS_API_HEADERS_JSON must be a JSON object of HTTP headers.'), { statusCode: 503 });
    }
    for (const [name, value] of Object.entries(parsed)) {
      if (typeof value !== 'string' || /[\r\n]/.test(name + value)) continue;
      headers[name] = value;
    }
  }

  // Simple credentials are supported as a convenience. When IRIS supplies a
  // different scheme, put its exact header name/value pair in IRIS_API_HEADERS_JSON.
  if (process.env.IRIS_API_KEY) {
    headers[process.env.IRIS_API_KEY_HEADER || 'x-api-key'] = process.env.IRIS_API_KEY;
  }
  if (process.env.IRIS_CLIENT_ID) {
    headers[process.env.IRIS_CLIENT_ID_HEADER || 'client-id'] = process.env.IRIS_CLIENT_ID;
  }
  if (process.env.IRIS_CLIENT_SECRET) {
    headers[process.env.IRIS_CLIENT_SECRET_HEADER || 'client-secret'] = process.env.IRIS_CLIENT_SECRET;
  }

  const hasCredentials = Object.keys(headers).some((name) => !['Accept', 'Content-Type', 'User-Agent'].includes(name));
  if (!hasCredentials) {
    throw Object.assign(new Error('IRIS Peridot is not configured. Add the API credentials supplied by IRIS to the server environment.'), { statusCode: 503 });
  }
  return headers;
}

function getBaseUrl() {
  const value = String(process.env.IRIS_API_BASE_URL || DEFAULT_BASE_URL).trim();
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Object.assign(new Error('IRIS_API_BASE_URL is not a valid URL.'), { statusCode: 503 });
  }
  if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw Object.assign(new Error('IRIS_API_BASE_URL must use HTTPS.'), { statusCode: 503 });
  }
  return url;
}

function unwrap(payload) {
  if (!payload || typeof payload !== 'object') return {};
  let value = payload;
  for (let i = 0; i < 3; i += 1) {
    const next = value.data || value.result || value.response || value.taxpayer;
    if (!next || typeof next !== 'object' || Array.isArray(next)) break;
    value = next;
  }
  return value;
}

async function request(path, params) {
  const base = getBaseUrl();
  const url = new URL(path, base);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (key && value !== undefined && value !== null && String(value).trim() !== '') {
      url.searchParams.set(key, String(value));
    }
  });

  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: getHeaders(),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    const message = error?.name === 'TimeoutError'
      ? 'IRIS Peridot did not respond within 15 seconds.'
      : 'Could not connect to IRIS Peridot. Please try again.';
    throw Object.assign(new Error(message), { statusCode: 502 });
  }

  const text = await response.text();
  let payload = {};
  if (text) {
    try { payload = JSON.parse(text); }
    catch { payload = { message: text.slice(0, 400) }; }
  }

  if (!response.ok) {
    const providerMessage = payload?.message || payload?.error?.message;
    const message = response.status === 401 || response.status === 403
      ? 'IRIS Peridot rejected the configured credentials. Check the API headers and environment.'
      : (response.status === 404 ? 'The requested IRIS Peridot endpoint or record was not found.' : (providerMessage || 'IRIS Peridot returned an error.'));
    throw Object.assign(new Error(message), { statusCode: response.status === 401 || response.status === 403 ? 503 : (response.status === 404 ? 404 : 502) });
  }

  if (payload?.error || payload?.success === false) {
    throw Object.assign(new Error(payload.message || payload.error?.message || 'IRIS Peridot could not complete the request.'), { statusCode: 422 });
  }
  return payload;
}

function firstText(...values) {
  const value = values.find((item) => item !== undefined && item !== null && String(item).trim() !== '');
  return value === undefined ? '' : String(value).trim();
}

function normalizeTaxpayerPayload(payload, gstin) {
  const data = unwrap(payload);
  const address = data.pradr?.adr ||
    data.principalPlaceOfBusiness ||
    data.principal_place_of_business ||
    data.registeredAddress ||
    data.address ||
    {};
  const addressText = typeof address === 'string'
    ? address
    : [
        address.bno, address.flno, address.bnm, address.st, address.loc,
        address.dst, address.stcd, address.pncd, address.address1, address.address2,
        address.building, address.street, address.locality, address.district,
        address.state, address.pincode
      ].filter(Boolean).join(', ');

  return {
    gstin,
    legalName: firstText(data.lgnm, data.legalName, data.legal_name, data.legal_name_of_business, data.name),
    tradeName: firstText(data.tradeNam, data.tradeName, data.trade_name, data.trade_name_of_business),
    registrationStatus: firstText(data.sts, data.registrationStatus, data.registration_status, data.status),
    address: addressText,
    city: firstText(address.dst, address.district, address.loc, address.city, data.city, data.district),
    stateCode: firstText(address.stateCode, address.state_code, gstin.slice(0, 2)),
    stateName: firstText(address.stcd, address.state, address.stateName, data.stateName, data.state),
    pincode: firstText(address.pncd, address.pincode, data.pincode, data.pinCode)
  };
}

function normalizeBankVerificationPayload(payload) {
  const data = unwrap(payload);
  const verification = data.verification && typeof data.verification === 'object' ? data.verification : data;
  const statusText = firstText(
    verification.verificationStatus,
    verification.accountVerificationStatus,
    verification.accountStatus,
    verification.resultStatus,
    verification.status,
    verification.responseStatus
  );
  const normalizedStatus = statusText.toLowerCase();
  const verified =
    verification.verified === true ||
    verification.isVerified === true ||
    verification.isValid === true ||
    verification.accountExists === true ||
    verification.nameMatch === true ||
    ['verified', 'valid', 'success', 'successful', 'active', 'matched', 'match'].includes(normalizedStatus);

  return {
    verified,
    providerStatus: statusText || (verified ? 'VERIFIED' : 'UNCONFIRMED'),
    accountHolderName: firstText(
      verification.accountHolderName,
      verification.beneficiaryName,
      verification.accountName,
      verification.name,
      verification.registeredName,
      verification.nameAsPerBank
    ),
    bankName: firstText(verification.bankName, verification.bank, verification.bank_name),
    branch: firstText(verification.branch, verification.branchName, verification.branch_name),
    reference: firstText(verification.referenceId, verification.refId, verification.transactionId, verification.requestId, verification.rrn),
    message: firstText(verification.message, verification.description, verification.remarks, payload?.message) ||
      (verified ? 'IRIS reported the bank account as verified.' : 'IRIS returned a response, but it did not confirm the bank account as verified.')
  };
}

async function lookupTaxpayer(gstin) {
  const param = process.env.IRIS_GSTIN_QUERY_PARAM || 'gstin';
  const path = process.env.IRIS_GSTIN_PATH || '/api/search';
  const payload = await request(path, { [param]: gstin });
  const taxpayer = normalizeTaxpayerPayload(payload, gstin);
  if (!taxpayer.legalName && !taxpayer.tradeName && !taxpayer.address) {
    throw Object.assign(new Error('IRIS returned no usable taxpayer name or principal place of business for this GSTIN.'), { statusCode: 502 });
  }
  return taxpayer;
}

async function verifyBankAccount({ accountNumber, ifsc, accountHolderName = '' }) {
  const params = {
    [process.env.IRIS_BANK_ACCOUNT_QUERY_PARAM || 'accountNumber']: accountNumber,
    [process.env.IRIS_BANK_IFSC_QUERY_PARAM || 'ifsc']: ifsc
  };
  const holderParam = process.env.IRIS_BANK_HOLDER_QUERY_PARAM || 'accountHolderName';
  if (holderParam) params[holderParam] = accountHolderName;
  const path = process.env.IRIS_BANK_VERIFY_PATH || '/api/verification/bankAccount';
  return normalizeBankVerificationPayload(await request(path, params));
}

module.exports = {
  lookupTaxpayer,
  verifyBankAccount,
  normalizeTaxpayerPayload,
  normalizeBankVerificationPayload
};
