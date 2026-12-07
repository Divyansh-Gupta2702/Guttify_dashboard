export interface IndianCityEntry {
  city: string;
  state: string;
  aliases?: string[];
}

export const INDIAN_STATES: string[] = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

export const INDIAN_CITIES: IndianCityEntry[] = [
  // Maharashtra
  { city: "Mumbai", state: "Maharashtra", aliases: ["Bombay", "Navi Mumbai", "Thane"] },
  { city: "Navi Mumbai", state: "Maharashtra" },
  { city: "Thane", state: "Maharashtra" },
  { city: "Kalyan", state: "Maharashtra" },
  { city: "Vasai-Virar", state: "Maharashtra" },
  { city: "Pune", state: "Maharashtra", aliases: ["Pimpri-Chinchwad"] },
  { city: "Nagpur", state: "Maharashtra" },
  { city: "Nashik", state: "Maharashtra" },
  { city: "Aurangabad", state: "Maharashtra", aliases: ["Chhatrapati Sambhajinagar"] },
  { city: "Solapur", state: "Maharashtra" },
  { city: "Kolhapur", state: "Maharashtra" },
  { city: "Amravati", state: "Maharashtra" },
  { city: "Nanded", state: "Maharashtra" },
  { city: "Sangli", state: "Maharashtra" },
  { city: "Jalgaon", state: "Maharashtra" },
  { city: "Akola", state: "Maharashtra" },
  { city: "Latur", state: "Maharashtra" },
  { city: "Ahmednagar", state: "Maharashtra" },
  { city: "Satara", state: "Maharashtra" },
  { city: "Panvel", state: "Maharashtra" },
  // Delhi NCR & Haryana & UP
  { city: "New Delhi", state: "Delhi", aliases: ["Delhi"] },
  { city: "Delhi", state: "Delhi", aliases: ["New Delhi"] },
  { city: "Gurugram", state: "Haryana", aliases: ["Gurgaon"] },
  { city: "Faridabad", state: "Haryana" },
  { city: "Panipat", state: "Haryana" },
  { city: "Ambala", state: "Haryana" },
  { city: "Karnal", state: "Haryana" },
  { city: "Rohtak", state: "Haryana" },
  { city: "Hisar", state: "Haryana" },
  { city: "Sonipat", state: "Haryana" },
  { city: "Panchkula", state: "Haryana" },
  { city: "Yamunanagar", state: "Haryana" },
  { city: "Noida", state: "Uttar Pradesh", aliases: ["Greater Noida"] },
  { city: "Greater Noida", state: "Uttar Pradesh" },
  { city: "Ghaziabad", state: "Uttar Pradesh" },
  { city: "Lucknow", state: "Uttar Pradesh" },
  { city: "Kanpur", state: "Uttar Pradesh" },
  { city: "Varanasi", state: "Uttar Pradesh", aliases: ["Banaras"] },
  { city: "Agra", state: "Uttar Pradesh" },
  { city: "Prayagraj", state: "Uttar Pradesh", aliases: ["Allahabad"] },
  { city: "Meerut", state: "Uttar Pradesh" },
  { city: "Bareilly", state: "Uttar Pradesh" },
  { city: "Aligarh", state: "Uttar Pradesh" },
  { city: "Moradabad", state: "Uttar Pradesh" },
  { city: "Gorakhpur", state: "Uttar Pradesh" },
  { city: "Jhansi", state: "Uttar Pradesh" },
  { city: "Mathura", state: "Uttar Pradesh" },
  { city: "Ayodhya", state: "Uttar Pradesh", aliases: ["Faizabad"] },
  { city: "Saharanpur", state: "Uttar Pradesh" },
  // Karnataka
  { city: "Bengaluru", state: "Karnataka", aliases: ["Bangalore"] },
  { city: "Mysuru", state: "Karnataka", aliases: ["Mysore"] },
  { city: "Mangaluru", state: "Karnataka", aliases: ["Mangalore"] },
  { city: "Hubballi", state: "Karnataka", aliases: ["Hubli", "Dharwad"] },
  { city: "Belagavi", state: "Karnataka", aliases: ["Belgaum"] },
  { city: "Kalaburagi", state: "Karnataka", aliases: ["Gulbarga"] },
  { city: "Davanagere", state: "Karnataka" },
  { city: "Ballari", state: "Karnataka", aliases: ["Bellary"] },
  { city: "Shivamogga", state: "Karnataka", aliases: ["Shimoga"] },
  { city: "Tumakuru", state: "Karnataka", aliases: ["Tumkur"] },
  { city: "Udupi", state: "Karnataka" },
  // Gujarat
  { city: "Ahmedabad", state: "Gujarat" },
  { city: "Surat", state: "Gujarat" },
  { city: "Vadodara", state: "Gujarat", aliases: ["Baroda"] },
  { city: "Rajkot", state: "Gujarat" },
  { city: "Bhavnagar", state: "Gujarat" },
  { city: "Jamnagar", state: "Gujarat" },
  { city: "Gandhinagar", state: "Gujarat" },
  { city: "Junagadh", state: "Gujarat" },
  { city: "Anand", state: "Gujarat" },
  { city: "Vapi", state: "Gujarat" },
  { city: "Bharuch", state: "Gujarat" },
  { city: "Mehsana", state: "Gujarat" },
  // Telangana & Andhra Pradesh
  { city: "Hyderabad", state: "Telangana" },
  { city: "Warangal", state: "Telangana" },
  { city: "Nizamabad", state: "Telangana" },
  { city: "Karimnagar", state: "Telangana" },
  { city: "Khammam", state: "Telangana" },
  { city: "Visakhapatnam", state: "Andhra Pradesh", aliases: ["Vizag"] },
  { city: "Vijayawada", state: "Andhra Pradesh" },
  { city: "Guntur", state: "Andhra Pradesh" },
  { city: "Tirupati", state: "Andhra Pradesh" },
  { city: "Nellore", state: "Andhra Pradesh" },
  { city: "Rajahmundry", state: "Andhra Pradesh" },
  { city: "Kurnool", state: "Andhra Pradesh" },
  { city: "Kakinada", state: "Andhra Pradesh" },
  { city: "Anantapur", state: "Andhra Pradesh" },
  // Tamil Nadu & Puducherry
  { city: "Chennai", state: "Tamil Nadu", aliases: ["Madras"] },
  { city: "Coimbatore", state: "Tamil Nadu" },
  { city: "Madurai", state: "Tamil Nadu" },
  { city: "Tiruchirappalli", state: "Tamil Nadu", aliases: ["Trichy"] },
  { city: "Salem", state: "Tamil Nadu" },
  { city: "Tirunelveli", state: "Tamil Nadu" },
  { city: "Tiruppur", state: "Tamil Nadu" },
  { city: "Erode", state: "Tamil Nadu" },
  { city: "Vellore", state: "Tamil Nadu" },
  { city: "Thoothukudi", state: "Tamil Nadu", aliases: ["Tuticorin"] },
  { city: "Thanjavur", state: "Tamil Nadu" },
  { city: "Puducherry", state: "Puducherry", aliases: ["Pondicherry"] },
  // Kerala
  { city: "Kochi", state: "Kerala", aliases: ["Cochin", "Ernakulam"] },
  { city: "Thiruvananthapuram", state: "Kerala", aliases: ["Trivandrum"] },
  { city: "Kozhikode", state: "Kerala", aliases: ["Calicut"] },
  { city: "Thrissur", state: "Kerala" },
  { city: "Kollam", state: "Kerala" },
  { city: "Kannur", state: "Kerala" },
  { city: "Kottayam", state: "Kerala" },
  { city: "Palakkad", state: "Kerala" },
  { city: "Alappuzha", state: "Kerala", aliases: ["Alleppey"] },
  // West Bengal & Northeast
  { city: "Kolkata", state: "West Bengal", aliases: ["Calcutta"] },
  { city: "Howrah", state: "West Bengal" },
  { city: "Siliguri", state: "West Bengal" },
  { city: "Durgapur", state: "West Bengal" },
  { city: "Asansol", state: "West Bengal" },
  { city: "Kharagpur", state: "West Bengal" },
  { city: "Bardhaman", state: "West Bengal", aliases: ["Burdwan"] },
  { city: "Guwahati", state: "Assam" },
  { city: "Dibrugarh", state: "Assam" },
  { city: "Silchar", state: "Assam" },
  { city: "Jorhat", state: "Assam" },
  { city: "Agartala", state: "Tripura" },
  { city: "Imphal", state: "Manipur" },
  { city: "Shillong", state: "Meghalaya" },
  { city: "Aizawl", state: "Mizoram" },
  { city: "Kohima", state: "Nagaland" },
  { city: "Dimapur", state: "Nagaland" },
  { city: "Itanagar", state: "Arunachal Pradesh" },
  { city: "Gangtok", state: "Sikkim" },
  // Rajasthan
  { city: "Jaipur", state: "Rajasthan" },
  { city: "Jodhpur", state: "Rajasthan" },
  { city: "Udaipur", state: "Rajasthan" },
  { city: "Kota", state: "Rajasthan" },
  { city: "Bikaner", state: "Rajasthan" },
  { city: "Ajmer", state: "Rajasthan" },
  { city: "Alwar", state: "Rajasthan" },
  { city: "Bhilwara", state: "Rajasthan" },
  { city: "Sikar", state: "Rajasthan" },
  { city: "Sri Ganganagar", state: "Rajasthan" },
  // Madhya Pradesh & Chhattisgarh
  { city: "Indore", state: "Madhya Pradesh" },
  { city: "Bhopal", state: "Madhya Pradesh" },
  { city: "Jabalpur", state: "Madhya Pradesh" },
  { city: "Gwalior", state: "Madhya Pradesh" },
  { city: "Ujjain", state: "Madhya Pradesh" },
  { city: "Sagar", state: "Madhya Pradesh" },
  { city: "Rewa", state: "Madhya Pradesh" },
  { city: "Satna", state: "Madhya Pradesh" },
  { city: "Ratlam", state: "Madhya Pradesh" },
  { city: "Raipur", state: "Chhattisgarh" },
  { city: "Bilaspur", state: "Chhattisgarh" },
  { city: "Bhilai", state: "Chhattisgarh" },
  { city: "Durg", state: "Chhattisgarh" },
  { city: "Korba", state: "Chhattisgarh" },
  // Punjab, Chandigarh, Himachal, Uttarakhand, J&K, Ladakh
  { city: "Chandigarh", state: "Chandigarh" },
  { city: "Ludhiana", state: "Punjab" },
  { city: "Amritsar", state: "Punjab" },
  { city: "Jalandhar", state: "Punjab" },
  { city: "Patiala", state: "Punjab" },
  { city: "Bathinda", state: "Punjab" },
  { city: "Mohali", state: "Punjab", aliases: ["SAS Nagar"] },
  { city: "Pathankot", state: "Punjab" },
  { city: "Shimla", state: "Himachal Pradesh" },
  { city: "Dharamshala", state: "Himachal Pradesh" },
  { city: "Solan", state: "Himachal Pradesh" },
  { city: "Mandi", state: "Himachal Pradesh" },
  { city: "Dehradun", state: "Uttarakhand" },
  { city: "Haridwar", state: "Uttarakhand" },
  { city: "Roorkee", state: "Uttarakhand" },
  { city: "Haldwani", state: "Uttarakhand" },
  { city: "Rishikesh", state: "Uttarakhand" },
  { city: "Nainital", state: "Uttarakhand" },
  { city: "Srinagar", state: "Jammu and Kashmir" },
  { city: "Jammu", state: "Jammu and Kashmir" },
  { city: "Leh", state: "Ladakh" },
  // Bihar, Jharkhand, Odisha
  { city: "Patna", state: "Bihar" },
  { city: "Gaya", state: "Bihar" },
  { city: "Muzaffarpur", state: "Bihar" },
  { city: "Bhagalpur", state: "Bihar" },
  { city: "Darbhanga", state: "Bihar" },
  { city: "Purnia", state: "Bihar" },
  { city: "Ranchi", state: "Jharkhand" },
  { city: "Jamshedpur", state: "Jharkhand" },
  { city: "Dhanbad", state: "Jharkhand" },
  { city: "Bokaro", state: "Jharkhand" },
  { city: "Hazaribagh", state: "Jharkhand" },
  { city: "Bhubaneswar", state: "Odisha" },
  { city: "Cuttack", state: "Odisha" },
  { city: "Rourkela", state: "Odisha" },
  { city: "Sambalpur", state: "Odisha" },
  { city: "Puri", state: "Odisha" },
  { city: "Berhampur", state: "Odisha" },
  // Goa & Islands & UTs
  { city: "Panaji", state: "Goa", aliases: ["Panjim"] },
  { city: "Margao", state: "Goa" },
  { city: "Vasco da Gama", state: "Goa" },
  { city: "Port Blair", state: "Andaman and Nicobar Islands" },
  { city: "Silvassa", state: "Dadra and Nagar Haveli and Daman and Diu" },
  { city: "Daman", state: "Dadra and Nagar Haveli and Daman and Diu" },
  { city: "Kavaratti", state: "Lakshadweep" },
];

export function searchIndianCities(
  query: string,
  limit = 10
): IndianCityEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return INDIAN_CITIES.slice(0, limit);

  const startsWith: IndianCityEntry[] = [];
  const includes: IndianCityEntry[] = [];

  for (const entry of INDIAN_CITIES) {
    const cityLower = entry.city.toLowerCase();
    const stateLower = entry.state.toLowerCase();
    const aliasMatch = entry.aliases?.some((a) =>
      a.toLowerCase().includes(q)
    );

    if (cityLower.startsWith(q)) {
      startsWith.push(entry);
    } else if (
      cityLower.includes(q) ||
      stateLower.includes(q) ||
      aliasMatch
    ) {
      includes.push(entry);
    }
  }

  return [...startsWith, ...includes].slice(0, limit);
}

export function searchIndianStates(query: string, limit = 10): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return INDIAN_STATES.slice(0, limit);
  const startsWith = INDIAN_STATES.filter((s) =>
    s.toLowerCase().startsWith(q)
  );
  const includes = INDIAN_STATES.filter(
    (s) => !s.toLowerCase().startsWith(q) && s.toLowerCase().includes(q)
  );
  return [...startsWith, ...includes].slice(0, limit);
}
