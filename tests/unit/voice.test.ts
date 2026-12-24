import { expect, it } from "vitest";
import { speakable } from "@/app/genie/useVoice";
import { isPlainYes } from "@/server/agent/approval";

it("a reply is spoken without symbols", () => {
  expect(speakable("I picked **Masala Dosa** for ₹1,272.\n\n* mild\n- 18 minutes\n\nShall I place this order?")).toBe("I picked Masala Dosa for 1272 rupees. mild 18 minutes Shall I place this order?");
});

it.each(["हाँ", "हां जी", "हाँ, कर दो", "ठीक है", "कर दीजिए", "जी हाँ ऑर्डर कर दो", "Yes.", "Yes place the order."])("speech recognition's yes counts: %s", (text) => {
  expect(isPlainYes(text)).toBe(true);
});
it.each(["नहीं", "हाँ लेकिन दो", "हाँ एक और", "मत करो", "रुको", "है", "कर दो एक और", "yes for two", "yet", "guess"])("and this doesn't: %s", (text) => {
  expect(isPlainYes(text)).toBe(false);
});
