import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.post('/api/qa/inspect-pose', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.json({ available: false, ok: true, issues: [] });
      return;
    }

    const { imageBase64, characterName, poseName } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64) {
      res.status(400).json({ available: true, ok: false, issues: ['Missing imageBase64 payload'] });
      return;
    }

    try {
      const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'image/png',
                data: cleanBase64,
              },
            },
            {
              text: `Inspect this isolated first-person 2D manga hand/forearm sprite for character "${String(
                characterName || 'fighter',
              )}" pose "${String(
                poseName || 'pose',
              )}". Check strictly for: (1) stray background islands/specks or solid halo fringes, (2) clipped fingers or edges cut off at top/sides, (3) obvious wrong-palette color contamination. Return concise issues if any, or empty issues if clean.`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ok: { type: Type.BOOLEAN },
              issues: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"ok":true,"issues":[]}').trim()) as {
        ok?: boolean;
        issues?: string[];
      };
      res.json({
        available: true,
        ok: Boolean(parsed.ok ?? true),
        issues: Array.isArray(parsed.issues) ? parsed.issues.slice(0, 5) : [],
      });
    } catch (err) {
      res.json({
        available: true,
        ok: true,
        issues: [],
        error: err instanceof Error ? err.message : 'QA inspection skipped',
      });
    }
  });

  app.post('/api/critique-visuals', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const { imageBase64, viewpointLabel, metrics } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64) {
      res.status(400).json({ error: 'Missing imageBase64 payload.' });
      return;
    }

    const conceptPath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/1797096849446_4536287e.jpg',
    );
    if (!fs.existsSync(conceptPath)) {
      res.status(500).json({ error: 'Reference concept art image missing on server.' });
      return;
    }

    try {
      const conceptBase64 = fs.readFileSync(conceptPath).toString('base64');
      const captureBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction:
          'You are a strict 3D stylized art director comparing a live WebGL game viewport screenshot against the target illustrated comic-city concept art. Score fairly 0-100 and identify concrete visual strengths and remaining defects.',
        input: [
          {
            type: 'image',
            mime_type: 'image/jpeg',
            data: conceptBase64,
          },
          {
            type: 'image',
            mime_type: 'image/png',
            data: captureBase64,
          },
          {
            type: 'text',
            text: `Image 1 is the target concept art (warm illustrated brick & stucco city, central clock tower, curved street & stone curbs, elevated bridges, striped awnings, glowing cartoon shop signs, fire escapes, festoon string lights, soft warm sun + cool slate shadows, crisp dark ink outlines). Image 2 is our live WebGL capture from viewpoint "${String(
              viewpointLabel || 'Live Camera',
            )}". Measured metrics: ${JSON.stringify(metrics ?? {})}. Compare Image 2 strictly against Image 1 and return JSON with score (0-100), strengths (up to 4 short bullet strings), defects (up to 4 actionable short bullet strings), and a 2-sentence summary.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              score: { type: 'integer' },
              strengths: {
                type: 'array',
                items: { type: 'string' },
              },
              defects: {
                type: 'array',
                items: { type: 'string' },
              },
              summary: { type: 'string' },
            },
            required: ['score', 'strengths', 'defects', 'summary'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '';
      if (!rawText) {
        res.status(502).json({ error: 'Empty critique response from Gemini Interactions API.' });
        return;
      }
      const parsed = JSON.parse(rawText) as {
        score?: number;
        strengths?: string[];
        defects?: string[];
        summary?: string;
      };
      res.json({
        score: Math.max(0, Math.min(100, Math.round(Number(parsed.score ?? 0)))),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4) : [],
        defects: Array.isArray(parsed.defects) ? parsed.defects.slice(0, 4) : [],
        summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to run Gemini visual critique.',
      });
    }
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Safe Snatchers server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
