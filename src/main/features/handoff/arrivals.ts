import { app, Notification } from 'electron';
import { testHooks } from '../../test-hooks';
import type { FeatureContext } from '../context';
import { codeOf } from './folder';

// Without a title, because it can be read while she is away from her Mac.
const READY = 'A draft from Claude is ready.';

/** How many are kept. Of older ones, a click may do nothing. */
const KEPT = 5;

/**
 * Makes the function that tells her of an answer, unless the window is in front and shows it anyway. A click on
 * what it puts up opens the window. It never throws: the answer is in, whether or not she hears of it.
 */
export function arrivalNotice({ mainWindow, openMainWindow }: Pick<FeatureContext, 'mainWindow' | 'openMainWindow'>): () => void {
  // Kept, because the click of one that has been collected is lost.
  const kept = new Set<Notification>();
  let warned = false;
  return () => {
    try {
      if (mainWindow()?.isFocused()) return;
      if (testHooks) {
        testHooks.notifications.push({ title: app.getName(), body: READY });
      } else if (Notification.isSupported()) {
        const notification = new Notification({ title: app.getName(), body: READY });
        kept.add(notification);
        for (const old of [...kept].slice(0, -KEPT)) kept.delete(old);
        notification.on('click', () => {
          kept.delete(notification);
          openMainWindow();
        });
        // A Mac refuses one this way, without throwing.
        notification.on('failed', (_event, error) => {
          kept.delete(notification);
          console.error('The Mac did not show that a draft is ready:', error);
        });
        notification.show();
      } else if (!warned) {
        warned = true;
        console.warn('Notifications are not supported here, so none tells of a draft');
      }
    } catch (error) {
      console.error('Nothing could tell that a draft is ready:', codeOf(error));
    }
  };
}
