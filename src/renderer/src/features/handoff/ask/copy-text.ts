/**
 * Puts a text on the clipboard, to be called on a click. The page has no permission for the clipboard, and this old
 * way needs none. False if it did not work.
 */
export function copyText(text: string): boolean {
  let copied = false;
  const put = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
    copied = true;
  };
  document.addEventListener('copy', put);
  try {
    return document.execCommand('copy') && copied;
  } finally {
    document.removeEventListener('copy', put);
  }
}
