import { DOCUMENT, Injectable, inject } from '@angular/core';

const RP_NAME = 'Portfolio Tracker';
const TIMEOUT_MS = 60_000;
/** "User verified" bit of the authenticator data flags (byte 32). */
const FLAGS_BYTE = 32;
const USER_VERIFIED = 0x04;

interface CredentialSignals {
  signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
}

/**
 * The device's own user check (Face ID, Touch ID, fingerprint, Windows Hello) through WebAuthn.
 * It only answers "did the device confirm its user?" for the app lock on this device. No server
 * checks the signature, so it must never be used to sign in or to authorize a request.
 */
@Injectable({ providedIn: 'root' })
export class PlatformVerifier {
  private readonly window = inject(DOCUMENT).defaultView;

  async isAvailable(): Promise<boolean> {
    try {
      const api = this.window?.PublicKeyCredential;
      return (await api?.isUserVerifyingPlatformAuthenticatorAvailable()) ?? false;
    } catch {
      return false;
    }
  }

  /** Registers a credential for this device. Returns its id, or null if cancelled or refused. */
  async register(accountName: string): Promise<string | null> {
    try {
      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge: randomBytes(32),
          rp: { id: this.rpId(), name: RP_NAME },
          // Random per device: a shared id would replace another device's synced passkey.
          user: { id: randomBytes(16), name: accountName, displayName: accountName },
          pubKeyCredParams: [
            { type: 'public-key', alg: -8 },
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: TIMEOUT_MS,
        },
      })) as PublicKeyCredential | null;
      return credential ? toBase64Url(new Uint8Array(credential.rawId)) : null;
    } catch {
      return null;
    }
  }

  /** Asks the device to confirm its user with the registered credential. */
  async verify(credentialId: string): Promise<boolean> {
    const challenge = randomBytes(32);
    try {
      const credential = (await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: this.rpId(),
          allowCredentials: [
            { type: 'public-key', id: fromBase64Url(credentialId), transports: ['internal'] },
          ],
          userVerification: 'required',
          timeout: TIMEOUT_MS,
        },
      })) as PublicKeyCredential | null;
      if (!credential || toBase64Url(new Uint8Array(credential.rawId)) !== credentialId) {
        return false;
      }
      const response = credential.response as AuthenticatorAssertionResponse;
      const client = JSON.parse(new TextDecoder().decode(response.clientDataJSON)) as {
        challenge?: string;
      };
      const flags = new Uint8Array(response.authenticatorData)[FLAGS_BYTE] ?? 0;
      return client.challenge === toBase64Url(challenge) && (flags & USER_VERIFIED) !== 0;
    } catch {
      // Cancelled, timed out, or the passkey was deleted from the device.
      return false;
    }
  }

  /** Tells the password manager the credential is no longer used, where browsers support it. */
  async forget(credentialId: string): Promise<void> {
    try {
      const api = this.window?.PublicKeyCredential as CredentialSignals | undefined;
      await api?.signalUnknownCredential?.({ rpId: this.rpId(), credentialId });
    } catch {
      // Tidying up only; the app has already stopped accepting the credential.
    }
  }

  private rpId(): string {
    return this.window?.location.hostname ?? '';
  }
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
}
