import { app, safeStorage } from "electron";
import { join } from "node:path";
import { FileSecureStore } from "../../desktop-core/main/security/secureStore";

const available = () => safeStorage.isEncryptionAvailable() && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");

export class SecureStore extends FileSecureStore {
  constructor(onDamaged: (name: string) => void = () => {}) {
    super(join(app.getPath("userData"), "secure-v1"), {
      encrypt(plaintext) {
        if (!available()) throw new Error("Linux keyring is unavailable. Unlock GNOME Keyring or KWallet and restart Levik VPN.");
        return safeStorage.encryptString(plaintext);
      },
      decrypt(ciphertext) {
        if (!available()) throw new Error("Unlock the system keyring and restart Levik VPN");
        return safeStorage.decryptString(ciphertext);
      },
    }, onDamaged);
  }
}
