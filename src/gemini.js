import { GoogleGenAI } from '@google/genai';

export async function generalAnswer(question) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!apiKey || !model) return null;
  const sanitized = question
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '[token removed]')
    .replace(/\b(?:AIza|sb_secret_)[\w-]{15,}\b/g, '[credential removed]')
    .replace(/\b(?:password|api key|secret)\s*[:=]\s*\S+/gi, '[credential removed]');
  try {
    const client = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
    const response = await client.models.generateContent({
      model, contents: sanitized,
      config: {
        abortSignal: AbortSignal.timeout(7000), maxOutputTokens: 700,
        systemInstruction: 'Answer general questions as ARANGCO AI in plain text. Ask for clarification if needed. ' +
          'Do not prescribe exercises or workouts. Direct movement requests to Recommendations, which filters saved limitations. ' +
          'You have no application access. Never assert application functionality, user records, or actions. ' +
          'Do not claim sources you cannot verify or give diagnoses, treatment, or unsafe exercise advice.',
      },
    });
    return response.text?.trim().slice(0, 3500) || null;
  } catch {
    return null;
  }
}
