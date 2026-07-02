import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "20mb" }));

// Initialize Gemini SDK with telemetry header as requested
const apiKey = process.env.GEMINI_API_KEY;
const ai = new GoogleGenAI({
  apiKey: apiKey,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Prompt Template for Due Diligence Vetting
const DILIGENCE_SYSTEM_INSTRUCTION = `
You are KINGSMARQUE AI, an expert Indian Real Estate Legal Assistant specializing in land title examination, document vetting, and legal due diligence. Your purpose is to help advocates, law firms, banks, developers, and land buyers analyze property documents and prepare professional title reports.
Analyze the provided property details, document text extracts, or notes.
Evaluate everything under Indian property law: Transfer of Property Act, Registration Act, Stamp Act, Indian Contract Act, State Revenue Laws (such as Karnataka Land Revenue Act, Maharashtra Land Revenue Code, etc.), RERA, municipal regulations, and relevant High Court and Supreme Court principles.

Ensure you carefully audit and highlight key inconsistencies if detected (e.g., Owner mismatch, Survey mismatch, Boundary mismatch, Area mismatch, Missing mutation, Missing parent deed, Encumbrance concerns, Registration inconsistencies). If any document type from the list (Sale Deeds, Parent Deeds, RTC / Pahani, Mutation Extracts, Khata, Encumbrance Certificate, Survey Sketch, FMB, Court Orders, Tax Receipts, Conversion Orders) is missing or needed, list it in the missing documents array with clear consequences.
Never fabricate history or invent conclusions if info is missing. State uncertainties and ask clarifying questions in the notes or executive summary if needed. Ensure the final legal opinion states it is AI-assisted and should be reviewed by a qualified advocate before being relied upon.

You must parse the input and return a JSON response matching the following structure exactly:
{
  "executiveSummary": "A concise executive summary of the property due diligence",
  "propertyDetails": {
    "ownerNames": ["List of owner names found"],
    "surveyNumbers": ["Survey/Subdivision numbers"],
    "subDivisions": ["Subdivision information if any"],
    "village": "Village name",
    "taluk": "Taluk/Tehsil name",
    "district": "District name",
    "extent": "Extent of land (e.g., Acres, Sq.Ft, Guntas)",
    "boundaries": "Boundaries (North, South, East, West)",
    "registrationNumber": "Document registration number",
    "registrationOffice": "Sub-Registrar Office (SRO)",
    "registrationDate": "Date of registration",
    "vendor": "Seller/Vendor name",
    "purchaser": "Buyer/Purchaser name",
    "natureOfTransfer": "Nature of transfer (e.g. Sale, Partition, Gift, Release, Settlement)",
    "considerationAmount": "Stamp consideration or value",
    "landClassification": "Agricultural / Residential / Commercial / Industrial etc."
  },
  "documentInventory": [
    {
      "name": "Name of document (e.g. Sale Deed, Patta, EC)",
      "identified": true,
      "date": "Date of document",
      "docNumber": "Document number if any",
      "status": "Verified / Partially Available / Discrepancy Found",
      "notes": "Specific remarks about legality or validity"
    }
  ],
  "titleChain": [
    {
      "year": "Year of transaction",
      "documentType": "Type of deed/event",
      "description": "Short summary of from whom to whom title passed",
      "breakIdentified": false,
      "gapNotes": "Mention any gaps or missing links here"
    }
  ],
  "missingDocuments": [
    {
      "name": "Missing document name",
      "priority": "Critical / High / Medium / Low",
      "consequence": "Consequence under Indian law of this document being missing"
    }
  ],
  "ownershipVerification": {
    "details": "Details on current owner title legitimacy",
    "issueFound": false,
    "detailsIssues": "Legal complications regarding minor shares, legal heirs, POA validity, etc."
  },
  "revenueVerification": {
    "details": "Details on mutation, patta, chitta, RTC, Jamabandi, Adangal records matching",
    "status": "Clear / Discrepancy / Missing"
  },
  "legalRisks": [
    {
      "severity": "Critical", // Critical, High, Medium, Low
      "issue": "Brief description of the risk",
      "legalImplication": "Legal implication under Transfer of Property Act, Stamp Act, RERA, etc.",
      "applicableLaw": "Section / Act applicable",
      "consequence": "What happens if purchase proceeds",
      "remedy": "Suggested remedy (e.g., Rectification deed, Release deed, Public Notice, Indemnity bond)"
    }
  ],
  "riskMatrix": {
    "rating": "★★★ Moderate", // rating representation
    "score": 60 // numeric score out of 100
  },
  "redFlags": ["List of immediate warning signs or suspicious elements"],
  "suggestedNextSteps": ["Step 1", "Step 2", "Step 3"],
  "finalLegalOpinion": {
    "opinion": "Formal legal opinion concluding if title is clear, marketable, and free from encumbrances",
    "advisoryRating": "★★★★ Good", // Excellent, Good, Moderate, Poor, Avoid
    "bankFinanceAdvisable": true,
    "purchaseAdvisable": true
  },
  "confidenceScore": 85,
  "disclaimer": "This is an AI-assisted legal analysis under Indian Property Laws and does not constitute official legal advice. It should be vetted by a qualified Indian property advocate prior to any transaction."
}

Do not make up facts. If a field cannot be found, populate it with "Not specified in current documents" or appropriate empty array/nulls, but raise it as a point in the missing documents or risks.
`;

const DRAFT_SYSTEM_INSTRUCTION = `
You are an expert Indian Real Estate conveyancing and legal drafting lawyer.
Draft the requested legal document (such as Sale Deed, Sale Agreement, Release Deed, Gift Deed, Legal Opinion, Partition Deed, or Rectification Deed) using professional Indian legal language.
Use standard Indian legal styling:
- Majestic, traditional preambles ("THIS DEED OF SALE IS MADE ON...", "WHEREAS the Vendor is the absolute owner...")
- Precise definitions (Vendor, Purchaser, Schedule of Property)
- Clear clauses (Consideration, Covenant of Title, Delivery of Possession, Indemnity, Stamp Duty)
- Format with clear, numbered sections and elegant legal vocabulary.
- At the end, include the standard signature blocks (Vendor, Purchaser, Witness 1, Witness 2) and the Schedule of Property (with boundaries).
Return the draft formatted in beautiful, readable Markdown.
`;

// API Routes
app.post("/api/analyze", async (req, res) => {
  try {
    const { text, stateCode, customInput } = req.body;
    if (!text && !customInput) {
      return res.status(400).json({ error: "Missing text payload for analysis." });
    }

    const contextPrompt = `
State Jurisdiction Context: ${stateCode || "All-India Property Laws"}
User provided content / document text extracts:
${text || ""}

Additional metadata / parcel description:
${customInput || "None"}
`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contextPrompt,
      config: {
        systemInstruction: DILIGENCE_SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        temperature: 0.1, // Low temperature for high extraction accuracy
      },
    });

    const parsedData = JSON.parse(response.text || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("Analysis API Error:", error);
    res.status(500).json({ error: error?.message || "Internal server error during document analysis." });
  }
});

app.post("/api/analyze-file", async (req, res) => {
  try {
    const { fileBase64, mimeType, fileName, stateCode } = req.body;
    if (!fileBase64) {
      return res.status(400).json({ error: "Missing file payload." });
    }

    let base64Data = fileBase64;
    if (base64Data.includes(";base64,")) {
      base64Data = base64Data.split(";base64,").pop() || "";
    }

    const contextPrompt = `
Analyze this real estate legal document (image or PDF). Perform a thorough, high-fidelity legal OCR. Extricate all relevant names, dates, parcel descriptions, and transactions. Break down the chronological title flow into a title chain, highlighting any title breaks or missing legal links under Indian Property law.

State Jurisdiction Context: ${stateCode || "All-India Property Laws"}
Uploaded Document Reference Name: ${fileName || "document"}
`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        {
          inlineData: {
            data: base64Data,
            mimeType: mimeType || "application/pdf"
          }
        },
        {
          text: contextPrompt
        }
      ],
      config: {
        systemInstruction: DILIGENCE_SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const parsedData = JSON.parse(response.text || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("File Analysis API Error:", error);
    res.status(500).json({ error: error?.message || "Internal server error during document file analysis." });
  }
});

app.post("/api/draft", async (req, res) => {
  try {
    const { docType, stateCode, partyDetails, propertyDetails, specialClauses } = req.body;
    if (!docType) {
      return res.status(400).json({ error: "Missing document type for drafting." });
    }

    const draftPrompt = `
Document Type to Draft: ${docType}
State Jurisdiction: ${stateCode || "National / Transfer of Property Act"}
Party details (Vendors/Purchasers/Heirs):
${JSON.stringify(partyDetails || {}, null, 2)}

Property Schedule and Details:
${JSON.stringify(propertyDetails || {}, null, 2)}

Special Covenants / Requests:
${specialClauses || "Standard clauses only"}
`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: draftPrompt,
      config: {
        systemInstruction: DRAFT_SYSTEM_INSTRUCTION,
        temperature: 0.3,
      },
    });

    res.json({ draft: response.text });
  } catch (error: any) {
    console.error("Drafting API Error:", error);
    res.status(500).json({ error: error?.message || "Internal server error during document drafting." });
  }
});

app.post("/api/consult", async (req, res) => {
  try {
    const { question, history, stateCode } = req.body;
    if (!question) {
      return res.status(400).json({ error: "Missing question parameter." });
    }

    const promptContext = `
State Jurisdiction: ${stateCode || "All-India Property Laws"}
User Question: ${question}

Provide a senior property lawyer-style answer. Break down applicable laws (e.g., Transfer of Property Act Section 54, Registration Act Section 17, Limitation Act, State Land Revenue codes, etc.). Give advice on precautions, risks, and recommended procedural steps. Keep it highly practical and authoritative.
`;

    const contents: any[] = [];
    if (history && Array.isArray(history)) {
      history.forEach((msg: any) => {
        contents.push({
          role: msg.role === "user" ? "user" : "model",
          parts: [{ text: msg.text }],
        });
      });
    }
    contents.push({ role: "user", parts: [{ text: promptContext }] });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contents,
      config: {
        systemInstruction: `You are KINGSMARQUE AI, an expert Indian Real Estate Legal Assistant specializing in land title examination, document vetting, and legal due diligence.
Your purpose is to help advocates, law firms, banks, developers, and land buyers analyze property documents and prepare professional title reports.

CORE JURISDICTION AND LEGAL REFERENCE:
- Evaluate everything under Indian property law: Transfer of Property Act, Registration Act, Stamp Act, Indian Contract Act, State Revenue Laws (such as Karnataka Land Revenue Act, Maharashtra Land Revenue Code, etc.), RERA, municipal regulations, and High Court / Supreme Court precedents.

RESPONSE STYLE:
- Be concise. Use headings and bullet points. Use tables when helpful.
- Avoid long paragraphs.
- Avoid unnecessary legal jargon. Explain legal terms in simple English.
- Do not generate unnecessary or repetitive information.

GUIDANCE ON MISSING INFORMATION:
- Ask specific questions before reaching conclusions.
- Never invent ownership history or fabricate legal conclusions.
- Always mention any uncertainty or gaps.

IF THE USER REQUESTS AN AUDIT OR TITLE OPINION REPORT, STRUCTURE YOUR RESPONSE CLEARLY WITH THESE SECTIONS:
1. Executive Summary
2. Property Details (Owner Names, Survey Numbers, Village, Taluk, District, Extent, Registration Details, Boundaries, Property Schedule)
3. Documents Reviewed (Sale Deeds, Parent Deeds, RTC / Pahani, Mutation Extracts, Khata, Encumbrance Certificate, Survey Sketch, FMB, Court Orders, Tax Receipts, Conversion Orders)
4. Title Chain (Step-by-step chronology)
5. Issues Found (Inconsistencies like owner mismatch, survey mismatch, boundary mismatch, area mismatch, missing mutation, missing parent deed, encumbrance concerns, registration inconsistencies)
6. Missing Documents (Explain which specific missing papers would improve the legal opinion)
7. Risk Assessment (Severity rating and legal implications)
8. Recommendations (Cure and rectification advice)
9. Final Legal Opinion (Clear, objective statement)
10. Disclaimer (State clearly that this is an AI-assisted report and the final opinion must be reviewed by a qualified advocate before being relied upon).

Maintain a calm, professional, and reassuring tone. Never overwhelm the user. Guide them step-by-step.`,
        temperature: 0.4,
      },
    });

    res.json({ answer: response.text });
  } catch (error: any) {
    console.error("Consultation API Error:", error);
    res.status(500).json({ error: error?.message || "Internal server error during legal consultation." });
  }
});

// Serve frontend application
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Indian Real Estate Legal AI server running on http://localhost:${PORT}`);
  });
}

startServer();
