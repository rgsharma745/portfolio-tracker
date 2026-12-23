import { ToastMessageOptions } from '@openng/optimus-ui/api';
import { SuccessNotifications } from './success-notifications';

describe('SuccessNotifications', () => {
  let service: SuccessNotifications;
  let shown: ToastMessageOptions[];

  beforeEach(() => {
    service = new SuccessNotifications();
    shown = [];
    service.messageObserver.subscribe((m) => shown.push(m as ToastMessageOptions));
  });

  it('offers no undo by default', async () => {
    service.show('Saved');
    expect(shown[0].data).toBeUndefined();
    await service.undo(shown[0]);
    expect(shown).toHaveLength(1);
  });

  it('runs the undo and confirms it', async () => {
    const undo = vi.fn().mockResolvedValue(null);
    service.show('Bill marked as paid', undo);
    await service.undo(shown[0]);
    expect(undo).toHaveBeenCalledOnce();
    expect(shown.at(-1)?.summary).toBe('Change undone');
  });

  it('says so when the undo fails', async () => {
    service.show('Bill marked as paid', () => Promise.resolve('No permission'));
    await service.undo(shown[0]);
    expect(shown.at(-1)).toMatchObject({ severity: 'error', detail: 'No permission' });

    service.show('Bill marked as paid', () => Promise.reject(new Error('x')));
    await service.undo(shown.at(-1)!);
    expect(shown.at(-1)).toMatchObject({ severity: 'error', detail: 'Try again from the page.' });
  });
});
