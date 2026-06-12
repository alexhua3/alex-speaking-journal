export async function writeClipboard(text, browserNavigator = navigator) {
  const clipboard = browserNavigator.clipboard;
  if (!clipboard?.writeText) {
    throw new Error("The Clipboard API is unavailable.");
  }

  await clipboard.writeText(text);
  return true;
}
