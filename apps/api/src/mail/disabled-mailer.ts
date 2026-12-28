import type { Mailer } from './mailer.js';

/**
 * The public demonstration sends no mail (D-36): the operations that would are refused before they get here. If one ever did, failing is
 * the safe answer, and the error names neither the address nor the link.
 */
export class DisabledMailer implements Mailer {
  async send(): Promise<void> {
    throw new Error('mail is disabled (MAILER=disabled)');
  }
}
