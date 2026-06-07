// Tiny smoke test: round-trip a secret through encrypt/decrypt and verify the
// settings store reads/writes correctly. Run with `npx tsx script/smoke-settings.ts`.
import { encryptSecret, decryptSecret, maskSecret } from "../server/crypto";
import {
  getSettings,
  saveSettings,
  maskedView,
  reloadSettings,
} from "../server/settings-store";

const sample = "sk-ant-test-1234567890abcdef";
const enc = encryptSecret(sample);
const dec = decryptSecret(enc);
console.log("encrypt prefix ok:", enc.startsWith("enc::v1::"));
console.log("decrypt round-trip ok:", dec === sample);
console.log("mask:", maskSecret(sample));

const before = getSettings();
console.log("initial provider:", before.llmProvider, "model:", before.llmModel);

saveSettings({ llmApiKey: sample, llmProvider: "perplexity", llmModel: "sonar-pro" });
const after = reloadSettings();
console.log("post-save provider:", after.llmProvider, "model:", after.llmModel);
console.log("api key round-tripped:", after.llmApiKey === sample);
console.log("masked view:", maskedView(after));

// Reset back so we don't pollute dev state.
saveSettings({ llmApiKey: "", llmProvider: before.llmProvider, llmModel: before.llmModel });
console.log("smoke ok");
