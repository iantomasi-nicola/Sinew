/**
 * The body of an answer as text, read only up to `maxBytes`: `null` when it is longer. A service (or whoever answers in its
 * place) could otherwise fill the memory of the page. Decoded as UTF-8, like `Response.text()`.
 */
export async function readTextUpTo(response: Response, maxBytes: number): Promise<string | null> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export const MEGABYTE = 1_048_576;
