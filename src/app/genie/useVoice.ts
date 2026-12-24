"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** The part of the browser's speech recognition that we use. TypeScript doesn't ship types for it. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
  stop(): void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export const LANGUAGES = [["en-IN", "English"], ["hi-IN", "हिन्दी"]] as const;
export type Language = (typeof LANGUAGES)[number][0];

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in your browser, then try again.",
  "service-not-allowed": "This browser doesn’t allow speech recognition. Chrome, Edge and Safari do.",
  "audio-capture": "No microphone was found.",
  "no-speech": "I didn’t hear anything. Tap the microphone and try again.",
  network: "Speech recognition couldn’t be reached. Some browsers, such as Brave, switch it off. Chrome and Edge work.",
};

const recognizer = () => (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
const never = () => () => {};

/** Listens once, shows the words as they come, and hands over the final sentence. */
export function useVoice(onSentence: (text: string) => void) {
  const supported = useSyncExternalStore(never, () => recognizer() !== undefined, () => false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const current = useRef<Recognition | null>(null);
  const deliver = useRef(onSentence);
  useEffect(() => {
    deliver.current = onSentence;
  }, [onSentence]);
  useEffect(() => () => current.current?.abort(), []);

  const listen = useCallback((language: Language) => {
    const Recognizer = recognizer();
    if (!Recognizer || current.current) return;
    window.speechSynthesis?.cancel(); // or it would hear itself
    const recognition = new Recognizer();
    current.current = recognition;
    recognition.lang = language;
    recognition.interimResults = true;
    let sentence = "";
    recognition.onresult = ({ results }) => {
      const list = Array.from(results);
      setHeard(list.map((r) => r[0]?.transcript ?? "").join(" "));
      if (list.every((r) => r.isFinal)) sentence = list.map((r) => r[0]?.transcript ?? "").join(" ").trim();
    };
    recognition.onerror = ({ error }) => {
      if (error !== "aborted") setProblem(PROBLEMS[error] ?? "That didn’t work. Please try again, or type.");
    };
    recognition.onend = () => {
      current.current = null;
      setListening(false);
      setHeard("");
      if (sentence) deliver.current(sentence);
    };
    setProblem(null);
    setHeard("");
    setListening(true);
    try {
      recognition.start();
    } catch {
      current.current = null;
      setListening(false);
    }
  }, []);

  const finish = useCallback(() => current.current?.stop(), []);
  return { supported, listening, heard, problem, listen, finish };
}

/** What a voice should say: no symbols, and rupees as a word. */
export const speakable = (text: string) =>
  text
    .replace(/₹\s?([\d,]+)/g, (_, amount: string) => `${amount.replaceAll(",", "")} rupees`)
    .replace(/\*\*/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

export function speak(text: string): void {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(speakable(text));
  words.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  window.speechSynthesis.speak(words);
}
export const stopSpeaking = () => window.speechSynthesis?.cancel();
