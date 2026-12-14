import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { serverEnv } from "@/lib/server-env";

let anthropicClient: Anthropic | undefined;
let openaiClient: OpenAI | undefined;

export function anthropic(): Anthropic {
  anthropicClient ??= new Anthropic({ apiKey: serverEnv().ANTHROPIC_API_KEY });
  return anthropicClient;
}

export function openai(): OpenAI {
  openaiClient ??= new OpenAI({ apiKey: serverEnv().OPENAI_API_KEY });
  return openaiClient;
}
