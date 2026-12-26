export interface ParsedLead {
  name: string;
  phone: string;
  email?: string;
  campaignName?: string;
  formName?: string;
  city?: string;
  disease?: string;
  notes?: string;
}

const ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&nbsp;": " ",
  "&ndash;": "–",
  "&mdash;": "—",
  "&lsquo;": "'",
  "&rsquo;": "'",
  "&ldquo;": '"',
  "&rdquo;": '"',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|ndash|mdash|lsquo|rsquo|ldquo|rdquo);/gi,
    (match, body: string) => {
      const lower = match.toLowerCase();
      if (ENTITY_MAP[lower]) {
        return ENTITY_MAP[lower];
      }
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const cp = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : match;
      }
      if (body.startsWith("#")) {
        const cp = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : match;
      }
      return " ";
    }
  );
}

/**
 * Splits concatenated inline key-value lead fields (e.g. "Campaign: XAdset: YCity: Z")
 * onto separate lines so each field is extracted independently.
 */
function splitInlineLeadFields(line: string): string[] {
  const inlineLabelPattern =
    /(?:^|(?<=[\s\p{Ll}\p{Lo}\p{M}\p{N}\p{P}]))((?:Full Name|Lead Name|Customer Name|Patient Name|Phone Number|Mobile Number|Whatsapp Number|Contact Number|Email Address|Campaign Name|Form Name|Lead Form|Ad Set|Adset|Ad Name|Health Issue|Health Problem|Medical Issue|Symptoms|Symptom|Problem|Disease|Ailment|Campaign|Whatsapp|Contact|Location|Address|Comments|Requirement|Inquiry|Message|Notes|Email|E-mail|Phone|Mobile|City|State|Form|Name|फ़ोन नंबर|फोन नंबर|मोबाइल नंबर|मोबाइल|रोगी का नाम|नाम|शहर|समस्या|रोग|बीमारी|तकलीफ)(?:\s*\([^)\n]{1,40}\))?\s*:(?!\/\/))/giu;

  // Match case-sensitive "Ad:" separately so words like "Lead:" or "Bad:" are never split.
  const inlineAdPattern =
    /(?:^|(?<=[\s\p{Ll}\p{Lo}\p{M}\p{N}\p{P}]))(Ad\s*:(?!\/\/))/gu;

  const withBreaks = line
    .replace(inlineLabelPattern, (match, label: string, offset: number) =>
      offset > 0 ? `\n${label}` : match
    )
    .replace(inlineAdPattern, (match, label: string, offset: number) =>
      offset > 0 ? `\n${label}` : match
    );

  return withBreaks
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Converts HTML email content into clean normalized lines for key-value extraction.
 */
export function htmlToPlainText(input: string): string {
  if (!input) return "";

  let text = input
    // Preserve breaks around table cells, paragraphs, divs, and list items
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|section|blockquote|table)>/gi, "\n")
    .replace(/<\/td>\s*<td[^>]*>/gi, ": ")
    .replace(/<\/th>\s*<td[^>]*>/gi, ": ")
    .replace(/<[^>]+>/g, " ");

  text = decodeHtmlEntities(text);

  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function cleanPhone(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
}

export interface ParseLeadOptions {
  ignoreEmails?: string[];
}

/**
 * Parses a Meta Lead Ads notification email (plain text or HTML) into structured lead fields.
 */
export function parseMetaLeadEmail(
  rawBody: string,
  subject?: string,
  options?: ParseLeadOptions
): ParsedLead | null {
  const plain = /<[a-z][\s\S]*>/i.test(rawBody)
    ? htmlToPlainText(rawBody)
    : decodeHtmlEntities(rawBody)
        .split(/\r?\n/)
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n");

  const combinedLines = plain.split("\n").flatMap(splitInlineLeadFields);
  const fields: Record<string, string> = {};

  for (const line of combinedLines) {
    const match = line.match(
      /^([\p{L}\p{M}\p{N} _/\-().]{2,60})\s*:\s*(?!\/\/)(.+)$/u
    );
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    const val = match[2].trim();
    if (val) {
      fields[key] = val;
    }
  }

  const pickField = (candidates: string[]): string | undefined => {
    for (const candidate of candidates) {
      for (const [k, v] of Object.entries(fields)) {
        if (k === candidate) {
          return v;
        }
      }
    }
    for (const candidate of candidates) {
      for (const [k, v] of Object.entries(fields)) {
        // Avoid matching "रोग" inside "रोगी का नाम" (patient name)
        if (candidate === "रोग" && k.includes("रोगी")) {
          continue;
        }
        if (k.includes(candidate)) {
          return v;
        }
      }
    }
    return undefined;
  };

  let name =
    pickField([
      "full name",
      "lead name",
      "customer name",
      "patient name",
      "रोगी का नाम",
      "नाम",
      "name",
    ]) ?? "";
  let phone =
    pickField([
      "phone number",
      "mobile number",
      "phone",
      "mobile",
      "whatsapp",
      "contact",
      "फ़ोन नंबर",
      "फोन नंबर",
      "मोबाइल नंबर",
      "मोबाइल",
    ]) ?? "";
  let email = pickField(["email address", "email", "e-mail"]);
  const campaignName = pickField(["campaign name", "campaign", "ad name"]);
  const formName = pickField(["form name", "form", "lead form", "adset", "ad set"]);
  const city = pickField(["city", "शहर", "location", "state", "address"]);
  const disease = pickField([
    "disease",
    "problem",
    "health issue",
    "health problem",
    "medical issue",
    "symptoms",
    "symptom",
    "ailment",
    "समस्या",
    "रोग",
    "बीमारी",
    "तकलीफ",
  ]);
  const notes = pickField(["notes", "message", "comments", "requirement", "inquiry"]);

  // Fallback regex for email if not labeled (skip forwarded headers & connector/system domains)
  if (!email) {
    const ignoredLinePrefix =
      /^(?:from|to|cc|bcc|reply-to|sender|date|subject)\s*:|^privyr alerts\b/i;
    const ignoredDomains = /(?:noreply|no-reply|privyr\.com|facebookmail\.com|awstrack\.me)/i;
    const bodyWithoutHeaders = combinedLines
      .filter((line) => !ignoredLinePrefix.test(line))
      .join("\n");
    const emailMatches =
      bodyWithoutHeaders.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
    const ignoredSet = new Set(
      (options?.ignoreEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)
    );
    const candidateEmail = emailMatches.find(
      (addr) => !ignoredDomains.test(addr) && !ignoredSet.has(addr.toLowerCase())
    );
    if (candidateEmail) {
      email = candidateEmail;
    }
  }

  // Fallback regex for phone if not labeled
  if (!phone) {
    const phoneMatch = plain.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);
    if (phoneMatch) {
      phone = phoneMatch[0];
    }
  }

  // Fallback name from subject (e.g. "New lead: John Doe" or "Assigned Lead: Rahul Mokal")
  if (!name && subject) {
    const subjMatch = subject.match(
      /(?:new|assigned)\s+lead\s*[:\-]\s*([^|\-–\n]+)/i
    );
    if (subjMatch) {
      name = subjMatch[1]
        .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+$/gu, "")
        .trim();
    }
  }

  const normalizedPhone = cleanPhone(phone);
  if (!name && !normalizedPhone) {
    return null;
  }

  return {
    name: name || "Unknown Lead",
    phone: normalizedPhone || "N/A",
    email: email?.trim() || undefined,
    campaignName: campaignName?.trim() || undefined,
    formName: formName?.trim() || undefined,
    city: city?.trim() || undefined,
    disease: disease?.trim() || undefined,
    notes: notes?.trim() || undefined,
  };
}
