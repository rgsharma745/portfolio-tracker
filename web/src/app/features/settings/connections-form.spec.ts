import {
  CONFIRMATION_TEXT,
  CamsForm,
  KiteForm,
  validateCamsForm,
  validateKiteForm,
} from './connections-form';

const KITE: KiteForm = {
  apiKey: ' samplekey1 ',
  apiSecret: ' sampleSecret ',
};
const CAMS: CamsForm = {
  email: 'sample@example.com',
  pan: ' abcde1234f ',
  pdfPassword: 'sample Pdf',
  gmailEmail: '',
  gmailAppPassword: 'abcd efgh\u00a0ijkl mnop',
  confirmationText: CONFIRMATION_TEXT,
};

describe('validateKiteForm', () => {
  it('trims the values', () => {
    expect(validateKiteForm(KITE, 'p1', null).value).toEqual({
      p_portfolio: 'p1',
      p_api_key: 'samplekey1',
      p_api_secret: 'sampleSecret',
    });
  });

  it('keeps the saved secret unless the API key changes', () => {
    const form = { ...KITE, apiSecret: '' };
    const kept = validateKiteForm(form, 'p1', { api_key: 'samplekey1' });
    expect(kept.value).toMatchObject({ p_portfolio: 'p1', p_api_secret: undefined });
    expect(validateKiteForm(form, 'p1', { api_key: 'old' }).errors.apiSecret).toBeTruthy();
    expect(validateKiteForm(form, 'p1', null).errors.apiSecret).toBeTruthy();
  });

  it('explains each invalid field', () => {
    const { errors, value } = validateKiteForm(
      { apiKey: 'no-dash', apiSecret: 'a\tb' },
      'p1',
      null,
    );
    expect(value).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['apiKey', 'apiSecret']);
  });
});

describe('validateCamsForm', () => {
  it('normalizes the PAN and the app password, and keeps spaces in the PDF password', () => {
    expect(validateCamsForm(CAMS, 'p1', false).value).toEqual({
      p_email: 'sample@example.com',
      p_gmail_email: undefined,
      p_portfolio: 'p1',
      p_confirmation_text: CONFIRMATION_TEXT,
      p_pan: 'ABCDE1234F',
      p_pdf_password: 'sample Pdf',
      p_gmail_app_password: 'abcdefghijklmnop',
    });
  });

  it('needs the passwords only for a new connection', () => {
    const form = { ...CAMS, pan: '', pdfPassword: '', gmailAppPassword: '' };
    expect(Object.keys(validateCamsForm(form, 'p1', false).errors).sort()).toEqual([
      'gmailAppPassword',
      'pdfPassword',
    ]);
    expect(validateCamsForm(form, 'p1', true).value).toMatchObject({
      p_portfolio: 'p1',
      p_pan: undefined,
      p_pdf_password: undefined,
      p_gmail_app_password: undefined,
    });
  });

  it('explains each invalid field', () => {
    const { errors } = validateCamsForm(
      {
        ...CAMS,
        email: 'sample',
        pan: 'ABC',
        pdfPassword: 'a\u00a0b',
        gmailEmail: 'x@',
        confirmationText: 'Sent to {email}',
      },
      'p1',
      false,
    );
    expect(Object.keys(errors).sort()).toEqual([
      'confirmationText',
      'email',
      'gmailEmail',
      'pan',
      'pdfPassword',
    ]);
  });
});
