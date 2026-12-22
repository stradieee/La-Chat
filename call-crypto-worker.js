let keyPromise = null;
let keyWaiter = null;
let keyWaiterResolve = null;

function installKey(rawKey) {
  keyPromise = crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  keyWaiterResolve?.();
  keyWaiter = null;
  keyWaiterResolve = null;
}

async function getKey() {
  if (!keyPromise) {
    keyWaiter ||= new Promise((resolve) => { keyWaiterResolve = resolve; });
    await keyWaiter;
  }
  return keyPromise;
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "key" && event.data.rawKey instanceof ArrayBuffer) installKey(event.data.rawKey);
});

self.addEventListener("rtctransform", (event) => {
  const transformer = event.transformer;
  const { operation, rawKey } = transformer.options;
  if (rawKey instanceof ArrayBuffer) installKey(rawKey);
  const prefix = crypto.getRandomValues(new Uint8Array(8));
  let counter = 0;

  const stream = new TransformStream({
    async transform(frame, controller) {
      try {
        const key = await getKey();
        const payload = new Uint8Array(frame.data);
        if (operation === "encrypt") {
          const nonce = new Uint8Array(12);
          nonce.set(prefix);
          new DataView(nonce.buffer).setUint32(8, counter++);
          const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, payload));
          const encrypted = new Uint8Array(14 + ciphertext.length);
          encrypted[0] = 0x4c;
          encrypted[1] = 0x43;
          encrypted.set(nonce, 2);
          encrypted.set(ciphertext, 14);
          frame.data = encrypted.buffer;
        } else {
          if (payload.length < 30 || payload[0] !== 0x4c || payload[1] !== 0x43) return;
          const nonce = payload.slice(2, 14);
          const cleartext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, payload.slice(14));
          frame.data = cleartext;
        }
        controller.enqueue(frame);
      } catch {
        // Never forward media frames that fail authentication or decryption.
      }
    },
  });
  transformer.readable.pipeThrough(stream).pipeTo(transformer.writable).catch(() => {});
});
