/** Starting charts. The owner edits them in Dashboard → Size guides (these are only used until then). They are plain geometry / unit conversions (circumference = π × diameter, 1 inch = 25.4 mm), so add your own size numbers as a column if you label sizes differently. */
export interface SizeGuideData { slug: string; name: string; unit: string; columns: string[]; rows: string[][]; tips: string[] }

export const DEFAULT_SIZE_GUIDES: SizeGuideData[] = [
  {
    slug: "ring",
    name: "Ring size",
    unit: "mm",
    columns: ["Inner diameter", "Inner circumference"],
    rows: [["14.0", "44.0"], ["14.5", "45.6"], ["15.0", "47.1"], ["15.5", "48.7"], ["16.0", "50.3"], ["16.5", "51.8"], ["17.0", "53.4"], ["17.5", "55.0"], ["18.0", "56.5"], ["18.5", "58.1"], ["19.0", "59.7"], ["19.5", "61.3"], ["20.0", "62.8"], ["20.5", "64.4"], ["21.0", "66.0"]],
    tips: [
      "Best way: measure a ring that already fits the same finger. Measure straight across the inside (the inner diameter).",
      "No ring to measure? Wrap a thin strip of paper around the finger, mark where it meets, and measure the length in mm. That is the inner circumference.",
      "Fingers are larger in the evening and in warm weather. Between two sizes? Choose the larger one.",
      "Need help? Send us your measurement on WhatsApp and we will suggest the right size.",
    ],
  },
  {
    slug: "bangle",
    name: "Bangle size",
    unit: "mm",
    columns: ["Inner diameter (inches)", "Inner diameter (mm)"],
    rows: [["2.25", "57.2"], ["2.5", "63.5"], ["2.75", "69.9"], ["3.0", "76.2"]],
    tips: [
      "Best way: measure a bangle that already fits you across the inside, edge to edge.",
      "Or close your fingers and thumb together and measure across the widest part of your hand (knuckles). Your bangle's inner diameter must be a little bigger than this.",
      "Between two sizes? Choose the larger one if you wear it with other bangles.",
    ],
  },
  {
    slug: "necklace",
    name: "Necklace length",
    unit: "inches",
    columns: ["Style", "Length", "Where it sits"],
    rows: [
      ["Choker", "14-16", "Close around the base of the neck"],
      ["Princess", "17-19", "Just below the collarbone"],
      ["Matinee", "20-24", "On the chest, over a high neckline"],
      ["Opera", "28-36", "Long, reaches the bust line"],
    ],
    tips: [
      "Measure a necklace you like with a tape along its full length, or measure around your neck with a tape and add the drop you want.",
      "Most chains have a small extender. Check the product details for the adjustable range.",
    ],
  },
];
