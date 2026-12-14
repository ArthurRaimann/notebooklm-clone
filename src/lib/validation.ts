import { z } from "zod";

export const uuidSchema = z.uuid();

export const notebookTitleSchema = z
  .string()
  .trim()
  .min(1, "Title cannot be empty.")
  .max(200, "Title is too long (max 200 characters).");
