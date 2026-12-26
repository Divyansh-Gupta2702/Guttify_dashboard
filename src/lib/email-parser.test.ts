import { describe, expect, it } from "vitest";
import { htmlToPlainText, parseMetaLeadEmail } from "./email-parser";

describe("parseMetaLeadEmail", () => {
  it("parses plain text Meta lead notification emails", () => {
    const body = `
      New Meta Lead Received
      Full Name: Aarav Sharma
      Phone Number: +91 98765-43210
      Email: aarav@example.com
      City: Mumbai
      Campaign Name: Summer_Wellness_2026
      Form Name: Express Callback Form
      Notes: Wants starter combo
    `;

    const parsed = parseMetaLeadEmail(body, "New lead: Aarav Sharma");
    expect(parsed).toEqual({
      name: "Aarav Sharma",
      phone: "+919876543210",
      email: "aarav@example.com",
      city: "Mumbai",
      campaignName: "Summer_Wellness_2026",
      formName: "Express Callback Form",
      notes: "Wants starter combo",
    });
  });

  it("parses HTML table Meta lead emails", () => {
    const html = `
      <div>
        <h2>Facebook Lead Ad</h2>
        <table>
          <tr><td>Full Name</td><td>Priya Nair</td></tr>
          <tr><td>Phone</td><td>9811122233</td></tr>
          <tr><td>Email</td><td>priya.nair@example.com</td></tr>
          <tr><td>Campaign</td><td>IG_Reels_Launch</td></tr>
        </table>
      </div>
    `;

    const plain = htmlToPlainText(html);
    expect(plain).toContain("Full Name: Priya Nair");

    const parsed = parseMetaLeadEmail(html);
    expect(parsed).toMatchObject({
      name: "Priya Nair",
      phone: "9811122233",
      email: "priya.nair@example.com",
      campaignName: "IG_Reels_Launch",
    });
  });

  it("falls back to regex and subject parsing for unstructured emails", () => {
    const body = "Please call this lead at +1 (415) 555-0199 or email lead@test.org asap.";
    const parsed = parseMetaLeadEmail(body, "New lead: John Carter - Promo");

    expect(parsed).toMatchObject({
      name: "John Carter",
      phone: "+14155550199",
      email: "lead@test.org",
    });
  });

  it("parses forwarded Privyr Alerts Facebook lead emails without capturing header emails", () => {
    const forwardedPrivyr = `
--------- Forwarded message ---------
From: Privyr Alerts <alerts-noreply@privyr.com>
Date: Tue, 1 Dec 2026 at 12:31
Subject: Assigned Lead: Rahul Mokal
To: <mis@lifechart.in>
You've been assigned a new lead from Facebook
Rahul Mokal
Facebook Lead via LifeChart Ayurveda
Campaign: New ad - Ayurveda
Adset: New Leads ad set
Ad: New Leads ad
City: ऐस
Full Name: Rahul Mokal
Phone Number: +918999308091
View this lead in Privyr to easily contact, manage, and follow up with them.
`;

    const parsed = parseMetaLeadEmail(
      forwardedPrivyr,
      "Fwd: Assigned Lead: Rahul Mokal"
    );
    expect(parsed).toEqual({
      name: "Rahul Mokal",
      phone: "+918999308091",
      email: undefined,
      campaignName: "New ad - Ayurveda",
      formName: "New Leads ad set",
      city: "ऐस",
      notes: undefined,
    });
  });

  it("parses the user's Assigned Lead: Test One email and ignores own mailbox email", () => {
    const testMail = `
Privyr Alerts (test) <honeysound4@gmail.com>
You've been assigned a new lead from Facebook
Test One
Facebook Lead via LifeChart Ayurveda
Campaign: New ad - Ayurveda
Adset: New Leads ad set
Ad: New Leads ad

City: Pune
Full Name: Test One
Phone Number: +919999900001

View this lead in Privyr to easily contact, manage, and follow up with them.
`;

    const parsed = parseMetaLeadEmail(testMail, "Assigned Lead: Test One");
    expect(parsed).toEqual({
      name: "Test One",
      phone: "+919999900001",
      email: undefined,
      campaignName: "New ad - Ayurveda",
      formName: "New Leads ad set",
      city: "Pune",
      notes: undefined,
    });
  });

  it("parses bilingual Hindi/English lead emails with city and problem/disease", () => {
    const hindiMail = `
      फ़ोन नंबर (Mobile Number): 7879455125
      रोगी का नाम (Name): श्रवण कुमार सोनी
      शहर (City): घंसौर सिवनी जिला मध्य प्रदेश
      समस्या (Problem): पेट का हमेशा फुले रहना अत्यधिक डकारे आना घबराहट होना दिल की धड़कन बढ़ना ,शुगर,मित्तल बालव प्रोलेप्स,अल्सर की समस्या है
    `;

    const parsed = parseMetaLeadEmail(hindiMail);
    expect(parsed).toEqual({
      name: "श्रवण कुमार सोनी",
      phone: "7879455125",
      email: undefined,
      campaignName: undefined,
      formName: undefined,
      city: "घंसौर सिवनी जिला मध्य प्रदेश",
      disease:
        "पेट का हमेशा फुले रहना अत्यधिक डकारे आना घबराहट होना दिल की धड़कन बढ़ना ,शुगर,मित्तल बालव प्रोलेप्स,अल्सर की समस्या है",
      notes: undefined,
    });
  });

  it("splits concatenated inline Privyr fields and decodes hex HTML entities", () => {
    const concatenated = `
      You've been assigned a new lead from Facebook
      Facebook Lead via LifeChart Ayurveda
      Campaign: New ad - AyurvedaAdset: New Leads ad setAd: New Leads ad – oct&#x27;26City: DelhiFull Name: Dheeraj JhaPhone Number: +919999963936
    `;

    const parsed = parseMetaLeadEmail(
      concatenated,
      "Fwd: Assigned Lead: Dheeraj Jha 🌟"
    );
    expect(parsed).toEqual({
      name: "Dheeraj Jha",
      phone: "+919999963936",
      email: undefined,
      campaignName: "New ad - Ayurveda",
      formName: "New Leads ad set",
      city: "Delhi",
      disease: undefined,
      notes: undefined,
    });
  });

  it("splits concatenated bilingual Hindi/English lead fields", () => {
    const concatenatedHindi = `
      Campaign: Dec 3026 with form – CopyAdset: New Leads ad setAd: New Leads adफ़ोन नंबर (Mobile Number): 9209418335रोगी का नाम (Name): Sunita Nitish Sharmaशहर (City): वरणगावसमस्या (Problem): acidity kab Anna pachan
    `;

    const parsed = parseMetaLeadEmail(
      concatenatedHindi,
      "Fwd: Assigned Lead: 9209418335 🌟"
    );
    expect(parsed).toEqual({
      name: "Sunita Nitish Sharma",
      phone: "9209418335",
      email: undefined,
      campaignName: "Dec 3026 with form – Copy",
      formName: "New Leads ad set",
      city: "वरणगाव",
      disease: "acidity kab Anna pachan",
      notes: undefined,
    });
  });

  it("returns null when neither name nor phone can be found", () => {
    expect(parseMetaLeadEmail("Weekly newsletter update without contact info")).toBeNull();
  });
});
