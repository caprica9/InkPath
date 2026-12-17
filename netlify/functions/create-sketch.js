// Zero-dependency Netlify Function for InkPath
// Set GEMINI_API_KEY in Netlify -> Site configuration -> Environment variables.

const STYLE_PROMPTS = {
  pencil: 'Detailed graphite pencil notebook sketch on warm cream dot-grid paper, soft cross-hatching shading, hand-drawn sketchbook aesthetic, clean composition, text-free, no watermarks',
  watercolor: 'Delicate fountain-pen ink and soft watercolor wash sketch on cold-press textured off-white paper, airy painterly washes, hand-drawn travel journal style, clean composition, text-free, no watermarks',
  charcoal: 'Expressive charcoal drawing on warm light gray textured paper, smudged velvety shadows, dramatic high-contrast fine art sketch, clean composition, text-free, no watermarks',
  comic: 'Crisp black-and-white indie comic book panel illustration with subtle screen-tone halftone shading and bold ink linework on bright white paper, expressive graphic novel style, clean composition, text-free, no watermarks'
};

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Netlify.' })
    };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const rawText = String(body.rawText || '').trim();
    const style = STYLE_PROMPTS[body.style] ? body.style : 'pencil';
    const textMode = body.textMode === 'polish' ? 'polish' : 'verbatim';
    const locationLabel = String(body.locationLabel || '').trim();

    if (!rawText) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Missing rawText' }) };
    }

    // 1. Ask Gemini to generate title, mood, optional polished text, and image prompt
    const sysPrompt = `You are helping a personal sketch diary app turn a daily note into a structured entry.
Return ONLY valid JSON with these keys:
- "title": short evocative diary title (3 to 6 words)
- "mood": one word mood label (e.g. Calm, Grateful, Energized, Reflective, Nostalgic, Happy)
- "polishedText": lightly cleaned-up, warm first-person diary version preserving the writer's voice
- "scenePrompt": concise visual description (1 sentence, no text/words in scene) capturing the essence of this note for a hand-drawn illustration.`;

    const gemRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${sysPrompt}\n\nLocation: ${locationLabel || 'Unspecified'}\nNote: ${rawText}` }]
            }
          ],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );

    let meta = {
      title: rawText.split(/[.!?]/)[0].slice(0, 38) || 'Daily sketch',
      mood: 'Reflective',
      polishedText: rawText,
      scenePrompt: `A quiet moment inspired by: ${rawText.slice(0, 140)}`
    };

    if (gemRes.ok) {
      const gemData = await gemRes.json();
      const txt = gemData?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (txt) {
        try { meta = { ...meta, ...JSON.parse(txt) }; } catch (_) {}
      }
    }

    // 2. Generate sketch illustration in the chosen style
    let imageDataUrl = null;
    try {
      const fullPrompt = `${STYLE_PROMPTS[style]}. Scene: ${meta.scenePrompt}${locationLabel ? ` (${locationLabel})` : ''}`;
      const imgRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instances: [{ prompt: fullPrompt }],
            parameters: { sampleCount: 1, aspectRatio: '4:3' }
          })
        }
      );
      if (imgRes.ok) {
        const imgData = await imgRes.json();
        const b64 = imgData?.predictions?.[0]?.bytesBase64Encoded;
        const mime = imgData?.predictions?.[0]?.mimeType || 'image/png';
        if (b64) imageDataUrl = `data:${mime};base64,${b64}`;
      }
    } catch (_) {}

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: meta.title,
        mood: meta.mood,
        text: textMode === 'polish' ? meta.polishedText : rawText,
        scenePrompt: meta.scenePrompt,
        imageDataUrl
      })
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message || 'Server error' })
    };
  }
};
