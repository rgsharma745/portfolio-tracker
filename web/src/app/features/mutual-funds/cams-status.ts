import {
  CAMS_CHECK_COOLDOWN_MS,
  CamsSync,
  camsInProgress,
  camsNextAllowed,
} from '../../core/data/cams.service';

export type CamsAction = 'review' | 'check' | 'sync';

/** What the Mutual Funds page says about one investor's sync. */
export interface CamsStatus {
  sync: CamsSync;
  icon: string;
  tone: 'info' | 'success' | 'error';
  title: string;
  detail: string;
  action: CamsAction | null;
  dismissible: boolean;
}

const WAITING_HELP = 'This usually takes a few minutes. You can leave this page.';

/** The status line of a sync, or null when there is nothing to say (imported, or never run). */
export function camsStatus(sync: CamsSync, now: number): CamsStatus | null {
  const running = camsInProgress(sync, now);
  const retry = camsNextAllowed(sync, now, CAMS_CHECK_COOLDOWN_MS) === null;
  switch (sync.status) {
    case 'queued':
    case 'requesting':
      return running
        ? {
            sync,
            icon: 'pi-clock',
            tone: 'info',
            title: 'Requesting the statement from CAMS',
            detail: WAITING_HELP,
            action: null,
            dismissible: false,
          }
        : {
            sync,
            icon: 'pi-exclamation-circle',
            tone: 'error',
            title: 'The CAMS sync did not finish',
            detail: 'Sync again. If this repeats, check the CAMS sync run in GitHub.',
            action: 'sync',
            dismissible: true,
          };
    case 'waiting':
      return {
        sync,
        icon: 'pi-envelope',
        tone: 'info',
        title: 'Waiting for the CAMS email',
        detail: sync.message ?? WAITING_HELP,
        action: retry ? 'check' : null,
        dismissible: false,
      };
    case 'ready':
      return {
        sync,
        icon: 'pi-file-check',
        tone: 'success',
        title: 'Statement ready',
        detail: 'Nothing is saved until you import it.',
        action: 'review',
        dismissible: false,
      };
    case 'failed':
      return {
        sync,
        icon: 'pi-exclamation-circle',
        tone: 'error',
        title: 'The CAMS sync failed',
        detail: sync.message ?? 'Sync again.',
        action: 'sync',
        dismissible: true,
      };
    default:
      return null;
  }
}
