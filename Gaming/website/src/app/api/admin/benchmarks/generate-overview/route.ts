import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  BenchmarkGenerateOverviewSchema,
  handleApiError,
  validateRequestBody,
} from "@/lib/api-validation";

export const dynamic = "force-dynamic";

interface GeneratedOverview {
  overview: string;
  detailedOverview: {
    story: string;
    gameplayLoop: string;
    keyMechanics: Array<{ name: string; desc: string }>;
  };
}

function parseJsonResponse(raw: string): GeneratedOverview | null {
  try {
    const cleaned = raw
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    const mechanics = Array.isArray(parsed?.detailedOverview?.keyMechanics)
      ? parsed.detailedOverview.keyMechanics
          .slice(0, 4)
          .filter((m: any) => m?.name && m?.desc)
          .map((m: any) => ({ name: String(m.name).trim(), desc: String(m.desc).trim() }))
      : [];

    if (!parsed?.overview || !parsed?.detailedOverview?.story || mechanics.length === 0) {
      return null;
    }

    return {
      overview: String(parsed.overview).trim(),
      detailedOverview: {
        story: String(parsed.detailedOverview.story).trim(),
        gameplayLoop: String(parsed.detailedOverview.gameplayLoop || "").trim(),
        keyMechanics: mechanics,
      },
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const authError = await requireAdmin(request);
    if (authError) return authError;

    const rawBody = await request.json();
    const validation = validateRequestBody(BenchmarkGenerateOverviewSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const { name, publisher, genre, releaseYear } = validation.data;

    if (!process.env.NVIDIA_API_KEY && !process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        {
          error:
            "No AI API key configured. Set NVIDIA_API_KEY (or GEMINI_API_KEY) in your environment variables.",
        },
        { status: 503 }
      );
    }

    const prompt = `Write a concise, accurate, editorial-grade game overview for a PC benchmark database.

Game: ${name}
${publisher ? `Publisher / Studio: ${publisher}` : ""}
${genre ? `Genre: ${genre}` : ""}
${releaseYear ? `Release Year / Engine: ${releaseYear}` : ""}

Respond ONLY with valid JSON matching this exact structure (no markdown fences, no commentary):
{
  "overview": "A crisp 1-2 sentence summary highlighting the game premise and visual/technical identity.",
  "detailedOverview": {
    "story": "One rich paragraph describing the setting, protagonist/premise, and narrative stakes.",
    "gameplayLoop": "One rich paragraph describing moment-to-moment gameplay, progression, and combat/exploration loop.",
    "keyMechanics": [
      { "name": "Mechanic 1", "desc": "1-2 sentences explaining how this core system works." },
      { "name": "Mechanic 2", "desc": "1-2 sentences explaining how this core system works." },
      { "name": "Mechanic 3", "desc": "1-2 sentences explaining how this core system works." },
      { "name": "Mechanic 4", "desc": "1-2 sentences explaining how this core system works." }
    ]
  }
}`;

    // Primary: NVIDIA NIM / Llama (per Mission Control AGENTS.md convention)
    if (process.env.NVIDIA_API_KEY) {
      const nimModels = [
        "meta/llama-3.1-70b-instruct",
        "meta/llama-3.2-11b-vision-instruct",
        "nvidia/nemotron-3-super-120b-a12b",
      ];
      for (const model of nimModels) {
        try {
          const nimRes = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: prompt }],
              temperature: 0.3,
              max_tokens: 1000,
              response_format: { type: "json_object" },
            }),
            signal: AbortSignal.timeout(20000),
          });
          if (nimRes.ok) {
            const data = await nimRes.json();
            const content = data?.choices?.[0]?.message?.content;
            if (content) {
              const parsed = parseJsonResponse(content);
              if (parsed) {
                return NextResponse.json({ ...parsed, provider: `nvidia:${model}` });
              }
            }
          }
        } catch {
          // try next model
        }
      }
    }

    // Fallback: Google Gemini
    if (process.env.GEMINI_API_KEY) {
      const geminiModels = [process.env.GEMINI_MODEL, "gemini-2.0-flash"].filter(
        Boolean
      ) as string[];
      for (const modelId of geminiModels) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${process.env.GEMINI_API_KEY}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.3, responseMimeType: "application/json" },
              }),
              signal: AbortSignal.timeout(20000),
            }
          );
          if (res.ok) {
            const data = await res.json();
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            const parsed = parseJsonResponse(rawText);
            if (parsed) {
              return NextResponse.json({ ...parsed, provider: `gemini:${modelId}` });
            }
          }
        } catch {
          // try next model
        }
      }
    }

    return NextResponse.json(
      { error: "AI providers could not generate a valid overview right now. Please try again." },
      { status: 502 }
    );
  } catch (error) {
    return handleApiError(
      "POST /api/admin/benchmarks/generate-overview",
      error,
      500,
      "Failed to generate game overview."
    );
  }
}
