const SAMPLE_NAMES = [
  "Aarav Sharma",
  "Priya Nair",
  "Rohan Verma",
  "Sneha Patel",
  "Vikram Singh",
  "Ananya Iyer",
  "Kabir Mehta",
  "Neha Gupta",
  "Siddharth Rao",
  "Divya Krishnan",
];

const SAMPLE_CITIES = [
  "Mumbai",
  "Bengaluru",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
  "Ahmedabad",
  "Jaipur",
];

const SAMPLE_CAMPAIGNS = [
  "Meta_Summer_Wellness_2026",
  "IG_Reels_SmartWatch_Launch",
  "FB_LeadGen_Skincare_Combo",
  "Meta_Festive_Offer_Leads",
];

const SAMPLE_FORMS = [
  "Instant Order Inquiry Form",
  "Express Callback Lead Form",
  "VIP Bundle Lead Form",
];

export function buildSimulatedMetaEmail(index: number): {
  subject: string;
  body: string;
} {
  const name = SAMPLE_NAMES[index % SAMPLE_NAMES.length];
  const city = SAMPLE_CITIES[index % SAMPLE_CITIES.length];
  const campaign = SAMPLE_CAMPAIGNS[index % SAMPLE_CAMPAIGNS.length];
  const form = SAMPLE_FORMS[index % SAMPLE_FORMS.length];
  const suffix = String(1000 + ((index * 379 + Date.now()) % 9000)).padStart(4, "0");
  const phone = `+91 98${String(100000 + ((index * 4127 + 12345) % 899999))}${suffix.slice(0, 2)}`;
  const emailHandle = name.toLowerCase().replace(/\s+/g, ".") + "." + suffix.slice(0, 2);

  return {
    subject: `New lead: ${name} - ${campaign}`,
    body: [
      "Meta Lead Ads Notification",
      `Full Name: ${name}`,
      `Phone Number: ${phone}`,
      `Email: ${emailHandle}@example.com`,
      `City: ${city}`,
      `Campaign Name: ${campaign}`,
      `Form Name: ${form}`,
      "Notes: Interested in starter pack, please call between 10 AM and 6 PM.",
    ].join("\n"),
  };
}
