import Dexie from "dexie";
const vault = new Dexie("StockPnLDevice");
vault.version(1).stores({ keys: "id" });
const keys = vault.table<
  {
    id: string;
    wrap: CryptoKey;
    iv: Uint8Array<ArrayBuffer>;
    data: ArrayBuffer;
  },
  string
>("keys");
export async function remember(value: string) {
  const wrap = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    wrap,
    new TextEncoder().encode(value),
  );
  await keys.put({ id: "fugle", wrap, iv, data });
}
export async function recall() {
  const row = await keys.get("fugle");
  return row
    ? new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: row.iv },
          row.wrap,
          row.data,
        ),
      )
    : "";
}
export const forget = () => keys.clear();
