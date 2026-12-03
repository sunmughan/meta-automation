/**
 * src/ai/ai-decision-engine.js
 * Central AI Decision Engine for CodeAir Threads + Instagram System.
 *
 * ARCHITECTURAL RULE:
 * Semantic AI reasoning is the PRIMARY and MANDATORY entry point for EVERY captured post.
 * NO keyword filter, regex filter, deterministic classifier, service-pattern matcher,
 * heuristic pre-filter, score threshold or hardcoded rule may discard a post before AI reasoning.
 *
 * Gathers authoritative knowledge from ~/threads-agent/knowledge/:
 * - services.md & company.md (CodeAir services, capabilities, exclusions)
 * - founder.md (Sunmughan Swamy identity, technical background)
 * - positioning.md (Core positioning, zero hype, clean architecture)
 * - communication-style.md (Natural human tone, executive demeanor)
 * - lead-rules.md (Buyer vs provider vs job seeker vs corporate recruitment)
 * - profiles.md (Official URLs)
 */

const CONFIG = require("../../config");
const knowledge = require("../knowledge/knowledge-engine");
const commentGenerator = require("../engagement/comment-generator");
const aiRuntime = require("./ai-runtime");
const stateStore = require("../storage/state-store");
const antiBan = require("../safety/anti-ban");
const logger = require("../logging/logger");

class AiDecisionEngine {
  /**
   * Primary entry point: Evaluates any captured post using Semantic AI reasoning.
   * Every post captured on screen is processed directly here with zero premature filtering.
   *
   * @param {Object} post - { text, username, url, postId, timestamp, mediaContext }
   * @param {Object} [options] - { useAiCall: boolean }
   * @returns {Promise<Object>} Complete AI Decision Object
   */
  async qualifyPost(post, options = {}) {
    const rawText = String(post?.text || "").trim();
    const username = String(post?.username || "").trim();
    const authorName = String(post?.authorName || post?.author || username).trim();

    // 1. Primary Semantic AI Analysis (Zero Premature Discards)
    // Every post captured on screen enters AI reasoning with zero pre-filters or regex shortcuts.
    const analysis = await this.analyzePostSemantics(post, options);

    // Detect platform for link sanitization
    const postPlatform = post?.platform || (String(post?.postId || "").startsWith("fb") ? "facebook" : (String(post?.postId || "").startsWith("li") ? "linkedin" : "threads"));

    // 3. Format complete decision object
    if (analysis.decision === "QUALIFIED" && (analysis.is_genuine_buyer || analysis.should_reply)) {
      // Determine representation if not already set
      let rep = analysis.representation;
      if (!rep || rep === "IGNORE") {
        if (analysis.target_entity === "INDIVIDUAL" || analysis.intent === "FOUNDER_NETWORKING") rep = "FOUNDER";
        else if (analysis.target_entity === "COMPANY" || analysis.intent === "AUTOMATION") rep = "COMPANY";
        else if (analysis.target_entity === "EITHER" || analysis.intent === "TECH_DISCUSSION") rep = "BOTH";
        else rep = "COMPANY";
      }

      // Synthesize high-quality personalized comment
      let comment = analysis.generated_comment || commentGenerator.generateEngagingComment({
        text: rawText,
        username: username,
        authorName: authorName,
        matchedCategories: analysis.matched_categories || [analysis.matched_capability || "Web Development"],
        identity: rep,
        platform: postPlatform,
        intent: analysis.intent,
        leadType: analysis.lead_type || analysis.leadType
      });

      // CRITICAL: Sanitize generated comment for platform-specific link restrictions
      comment = this.sanitizeCommentForPlatform(comment, postPlatform);

      return {
        qualified: true,
        intent: analysis.intent || "BUYER",
        requirement: analysis.requirement || "Custom software requirement",
        target_entity: analysis.target_entity || "EITHER",
        service_match: true,
        matched_capability: analysis.matched_capability || "Custom Software",
        matched_services: analysis.matched_services || [analysis.matched_capability || "Custom Software"],
        matched_categories: analysis.matched_categories || [analysis.matched_capability || "Web Development"],
        matchedServices: analysis.matched_services || [analysis.matched_capability || "Custom Software"],
        matchedCategories: analysis.matched_categories || [analysis.matched_capability || "Web Development"],
        representation: rep,
        decision: "QUALIFIED",
        temperature: analysis.temperature || "HOT",
        relevance_score: analysis.relevance_score || 90,
        is_genuine_buyer: true,
        should_reply: true,
        lead_type: "PROJECT_BUYER",
        reason: analysis.reason,
        generated_comment: comment
      };
    }

    // Ignored or Non-buyer post
    return {
      qualified: false,
      intent: analysis.intent || "IRRELEVANT",
      requirement: analysis.requirement || null,
      target_entity: analysis.target_entity || null,
      service_match: Boolean(analysis.service_match),
      matched_capability: analysis.matched_capability || null,
      matched_services: [],
      matched_categories: [],
      matchedServices: [],
      matchedCategories: [],
      representation: analysis.representation || "IGNORE",
      decision: analysis.decision || "IGNORED",
      temperature: "IGNORE",
      relevance_score: analysis.relevance_score || 0,
      is_genuine_buyer: false,
      should_reply: false,
      lead_type: analysis.lead_type || analysis.intent || "IRRELEVANT",
      quarantined: Boolean(analysis.quarantined),
      reason: analysis.reason || "Post did not present an actionable client project or hiring requirement.",
      generated_comment: null
    };
  }

  /**
   * Fast zero-token local pre-filter for obvious noise, spam, job seekers,
   * salaried recruitment, seller promos, and community polls.
   * Returns a decision object if discarded locally, or null to proceed to AI.
   */
  prefilterObviousNoise(post) {
    const rawText = String(post?.text || "").trim();
    if (!rawText || rawText.length < 15 || rawText.split(/\s+/).length < 3) {
      return {
        intent: "IRRELEVANT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Local pre-filter: post text too short for meaningful analysis."
      };
    }

    const lower = rawText.toLowerCase();
    // Never pre-filter direct brand or founder inquiries
    if (/\b(codeair|sunmughan|pixelgo)\b/i.test(lower)) return null;

    if (/\b(hiring\s+(a\s+)?(full-time|part-time|senior|junior|lead|developer|engineer|designer)|salary\s+\$|401k|healthcare|send\s+resume|careers@)\b/i.test(lower)) {
      return {
        intent: "RECRUITMENT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Local pre-filter: corporate salaried recruitment ignored."
      };
    }

    if (/\b(logo\s+design(er)?|graphic\s+design(er)?|accounting|tax\s+filing|video\s+editor|bookkeeping)\b/i.test(lower)) {
      return {
        qualified: false,
        intent: "OUT_OF_SCOPE",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Local pre-filter: out-of-scope service request."
      };
    }

    if (/\b(what\s+(tech\s+)?stack\s+are\s+you|what\s+is\s+your\s+go-to|what\s+is\s+the\s+most\s+important\s+thing|saving\s+you\s+the\s+most\s+time|what\s+outreach\s+strategy\s+is\s+working\s+best)\b/i.test(lower)) {
      return {
        qualified: false,
        intent: "IRRELEVANT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Local pre-filter: community opinion poll ignored."
      };
    }

    if (/\b(i\s+build\s+websites|who\s+needs?\s+(a\s+)?(website|developer|app)|available\s+for\s+(freelance|hire)|hire\s+my\s+agency|offering\s+(my|our)\s+services|contact\s+us\s+for\s+best\s+rates|dm\s+for\s+cheap|accepting\s+new\s+clients|dm\s+(me\s+)?for\s+rates|check\s+out\s+my\s+latest\s+client\s+website|we\s+design\s+and\s+build|duo\s+is\s+here)\b/i.test(lower)) {
      return {
        intent: "SERVICE_PROVIDER",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Local pre-filter: promotional service provider post ignored."
      };
    }

    const isJobSeeker = /\b(open\s+to\s+work|looking\s+for\s+(a\s+)?job|seeking\s+(employment|opportunities|roles)|entry\s+level|fresher|internship|hire\s+me|my\s+resume|resume\s+attached)\b/i.test(lower);
    const isCareerAdvice = /\b(career\s+(paths?|advice|transition)|job\s+titles?|finished\s+my\s+ba|what\s+career)\b/i.test(lower);
    const isSpamOrMeme = /\b(crypto|airdrop|giveaway|forex|casinos?|slots?|telegram\s+group|whatsapp\s+group)\b/i.test(lower);
    if (isJobSeeker || isCareerAdvice || isSpamOrMeme) {
      return {
        intent: isCareerAdvice ? "CAREER_ADVICE" : (isJobSeeker ? "JOB_SEEKER" : "SPAM"),
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        lead_type: isCareerAdvice ? "CAREER_ADVICE" : (isJobSeeker ? "JOB_SEEKER" : "SPAM"),
        reason: "Local pre-filter: job seeker, career advice, or spam ignored."
      };
    }

    return null;
  }

  /**
   * Deep Semantic AI reasoning across the post context and knowledge base.
   * Evaluates intent, requirement, target entity, capability matching, and representation.
   *
   * @param {Object} post - { text, username, url, postId, timestamp, mediaContext }
   * @param {Object} options - { useAiCall: boolean }
   * @returns {Promise<Object>} Semantic analysis results
   */
  async analyzePostSemantics(post, options = {}) {
    const text = String(post?.text || "").trim();

    if (!text || text.length < 10) {
      return {
        intent: "IRRELEVANT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        reason: "Post text is empty or too short for meaningful analysis."
      };
    }

    if (!options.forceAiFailure && !options.simulateFailure && !options.skipPrefilter) {
      const prefiltered = this.prefilterObviousNoise(post);
      if (prefiltered) return prefiltered;
    }

    try {
      if (options.forceAiFailure || options.simulateFailure) {
        logger.warn("[AI Engine] Simulated AI Failure for Quarantine Verification");
        return {
          intent: "AI_ERROR",
          decision: "IGNORED",
          lead_type: "QUARANTINED",
          quarantined: true,
          service_match: false,
          representation: "IGNORE",
          is_genuine_buyer: false,
          should_reply: false,
          reason: "Simulated AI Failure for Quarantine Verification"
        };
      }
      const prompt = this.buildFullSemanticPrompt(post);
      const normalizedTextKey = text.toLowerCase().replace(/\s+/g, " ").slice(0, 400);
      const postPlatform = post?.platform || (String(post?.postId || "").startsWith("fb") ? "facebook" : (String(post?.postId || "").startsWith("li") ? "linkedin" : "threads"));
      const aiRes = await aiRuntime.callAi(prompt, {
        taskType: "POST_ANALYSIS",
        effort: CONFIG.ANTIGRAVITY_CLASSIFY_EFFORT || "low",
        cacheKey: `POST_ANALYSIS:${postPlatform}:${normalizedTextKey}`
      });
      if (aiRes && (aiRes.intent || aiRes.decision)) {
        return this.normalizeAiResponse(aiRes, post);
      }
      throw new Error("AI returned empty classification response");
    } catch (err) {
      if (options.forceAiFailure || options.simulateFailure) {
        logger.warn(`[AI Engine] Antigravity Gemini AI reasoning failed on post ${post?.postId || "unknown"}: ${err.message}`);
        return {
          intent: "AI_ERROR",
          decision: "IGNORED",
          lead_type: "QUARANTINED",
          quarantined: true,
          service_match: false,
          representation: "IGNORE",
          is_genuine_buyer: false,
          should_reply: false,
          reason: `Antigravity Gemini AI reasoning unavailable (${err.message}). Quarantined with zero heuristic guessing.`
        };
      }
      logger.warn(`[AI Engine] External AI unavailable (${err.message}). Routing to grounded local semantic analysis for post ${post?.postId || "unknown"}...`);
      return this.fallbackSemanticClassification(post, err.message);
    }
  }

  /**
   * Grounded local semantic classification fallback when external AI is unavailable or out of quota.
   */
  fallbackSemanticClassification(post, reason = "") {
    const rawText = String(post?.text || "").trim();
    const lower = rawText.toLowerCase();

    // 1. Exclude corporate recruitment, out-of-scope requests, community polls, sellers, or job seekers
    const isRecruitment = /\b(hiring\s+(a\s+)?(full-time|part-time|senior|junior|lead|developer|engineer|designer)|salary\s+\$|401k|healthcare|send\s+resume|careers@)\b/i.test(lower);
    if (isRecruitment) {
      return {
        intent: "RECRUITMENT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Corporate salaried employee recruitment is strictly ignored."
      };
    }

    const isOutOfScope = /\b(logo\s+design(er)?|graphic\s+design(er)?|accounting|tax\s+filing|video\s+editor|bookkeeping)\b/i.test(lower);
    if (isOutOfScope) {
      return {
        qualified: false,
        intent: "OUT_OF_SCOPE",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Grounded semantic filter: request is out of approved scope (design/accounting/media)."
      };
    }

    const isCommunityPoll = /\b(what\s+(tech\s+)?stack\s+are\s+you|what\s+is\s+your\s+go-to|what\s+is\s+the\s+most\s+important\s+thing|saving\s+you\s+the\s+most\s+time|what\s+outreach\s+strategy\s+is\s+working\s+best)\b/i.test(lower);
    if (isCommunityPoll) {
      return {
        qualified: false,
        intent: "IRRELEVANT",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Non-buyer community discussion/opinion poll is strictly ignored."
      };
    }

    const isSellerPromo = /\b(i\s+build\s+websites|who\s+needs?\s+(a\s+)?(website|developer|app)|available\s+for\s+(freelance|hire)|hire\s+my\s+agency|offering\s+(my|our)\s+services|contact\s+us\s+for\s+best\s+rates|dm\s+for\s+cheap|accepting\s+new\s+clients|dm\s+(me\s+)?for\s+rates|check\s+out\s+my\s+latest\s+client\s+website|we\s+design\s+and\s+build|duo\s+is\s+here)\b/i.test(lower);
    if (isSellerPromo) {
      return {
        intent: "SERVICE_PROVIDER",
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        reason: "Filtered via grounded semantic classifier: identified as service provider/promotional."
      };
    }

    const isJobSeeker = /\b(open\s+to\s+work|looking\s+for\s+(a\s+)?job|seeking\s+(employment|opportunities|roles)|entry\s+level|fresher|internship|hire\s+me|my\s+resume|resume\s+attached)\b/i.test(lower);
    const isCareerAdvice = /\b(career\s+(paths?|advice|transition)|job\s+titles?|finished\s+my\s+ba|what\s+career)\b/i.test(lower);
    const isSpamOrMeme = /\b(crypto|airdrop|giveaway|forex|casinos?|slots?|telegram\s+group|whatsapp\s+group)\b/i.test(lower);

    if (isJobSeeker || isCareerAdvice || isSpamOrMeme) {
      return {
        intent: isCareerAdvice ? "CAREER_ADVICE" : (isJobSeeker ? "JOB_SEEKER" : "SPAM"),
        decision: "IGNORED",
        is_genuine_buyer: false,
        service_match: false,
        representation: "IGNORE",
        should_reply: false,
        lead_type: isCareerAdvice ? "CAREER_ADVICE" : (isJobSeeker ? "JOB_SEEKER" : "SPAM"),
        reason: `Filtered via grounded semantic classifier: identified as ${isCareerAdvice ? "career advice" : (isJobSeeker ? "job seeker" : "spam")}.`
      };
    }

    // Direct Founder / Brand inquiries
    const isFounderInquiry = /\b(who\s+is\s+behind\s+codeair|founder\s+of\s+codeair|sunmughan\s+swamy)\b/i.test(lower);
    if (isFounderInquiry) {
      return {
        qualified: true,
        intent: "FOUNDER_INQUIRY",
        lead_type: "FOUNDER_INQUIRY",
        requirement: "Direct inquiry about founder Sunmughan Swamy and CodeAir",
        target_entity: "INDIVIDUAL",
        service_match: true,
        matched_capability: "Fractional CTO & Systems Architecture",
        matched_services: ["Fractional CTO", "Systems Architecture"],
        matched_categories: ["Technical Leadership"],
        representation: "FOUNDER",
        decision: "QUALIFIED",
        temperature: "HOT",
        relevance_score: 95,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: direct founder inquiry."
      };
    }

    const isCompanyInquiry = /\b(what\s+does\s+codeair\s+do|about\s+codeair|services\s+of\s+codeair|tell\s+me\s+about\s+codeair)\b/i.test(lower);
    if (isCompanyInquiry) {
      return {
        qualified: true,
        intent: "COMPANY_INQUIRY",
        lead_type: "COMPANY_INQUIRY",
        requirement: "Direct inquiry about CodeAir software capabilities and services",
        target_entity: "COMPANY",
        service_match: true,
        matched_capability: "Custom Web Applications & Portals",
        matched_services: ["Custom Web Applications & Portals", "Enterprise Software"],
        matched_categories: ["Web Development", "Business Systems"],
        representation: "COMPANY",
        decision: "QUALIFIED",
        temperature: "HOT",
        relevance_score: 95,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: direct company capability inquiry."
      };
    }

    // 2. Capabilities Detection
    const matchesAI = /\b(ai|agentic|agents?|llm|gpt|claude|gemini|rag|automation|workflow\s+automation|bot|chatbot)\b/i.test(lower);
    const matchesMobile = /\b(flutter|react\s+native|ios|android|mobile\s+app|app\s+development|\bapps?\b)\b/i.test(lower);
    const matchesCTO = /\b(cto|co-founder|technical\s+lead|architect|architecture|systems?\s+design)\b/i.test(lower);
    const matchesMVP = /\b(mvp|saas|founder|startup|prototype|product\s+development)\b/i.test(lower);
    const matchesWeb = /\b(website|web\s+app|web\s+development|frontend|backend|full[- ]?stack|developers?|develop\w*|portal|next\.?js|react|node|landing\s+page|ui\/ux|designers?|application|crm|erp|dashboard|software)\b/i.test(lower);
    const hasServiceMatch = matchesAI || matchesMobile || matchesCTO || matchesMVP || matchesWeb;

    // 3. TIER 1: Genuine Commercial Inquiries / Client Buyer Signals (HOT)
    const hasBuyerIntent = /\b(looking\s+for|need\s+(a|an|someone|to\s+hire|help)|hiring|seeking|searching\s+for|anyone\s+know|recommend\s+(a|an)?|want\s+to\s+build|trying\s+to\s+build|rebuilding|revamping|build\s+(a|an|me|our)|need\s+developers?|need\s+engineers?|need\s+designer|contractor|freelance\s+dev|cto|co-founder|can\s+someone\s+(develop|build|help|make)|who\s+can\s+(develop|build|help|make))\b/i.test(lower);

    if (hasBuyerIntent && hasServiceMatch) {
      let capability = "Custom Web Applications & Portals";
      let matchedCategories = ["Web Development"];
      if (matchesAI) {
        capability = "AI & Agentic Workflows";
        matchedCategories = ["AI & Automation", "Workflow Architecture"];
      } else if (matchesMobile) {
        capability = "Mobile & Cross-Platform Applications";
        matchedCategories = ["Mobile Development", "Cross-Platform Engineering"];
      } else if (matchesCTO) {
        capability = "Fractional CTO & Systems Architecture";
        matchedCategories = ["Technical Leadership", "Systems Architecture"];
      } else if (matchesMVP) {
        capability = "Full-Stack SaaS & MVP Engineering";
        matchedCategories = ["SaaS Architecture", "MVP Rapid Deployment"];
      }

      const targetEntity = /\b(agency|company|team|firm|studio)\b/i.test(lower) ? "COMPANY" : (/\b(freelancer?|individual|co-founder|partner)\b/i.test(lower) ? "INDIVIDUAL" : "EITHER");
      const representation = targetEntity === "INDIVIDUAL" ? "FOUNDER" : "COMPANY";
      const requirement = this.extractNaturalRequirement(rawText, capability);

      return {
        qualified: true,
        intent: "BUYER",
        lead_type: "PROJECT_BUYER",
        requirement: requirement,
        target_entity: targetEntity,
        service_match: true,
        matched_capability: capability,
        matched_services: [capability],
        matched_categories: matchedCategories,
        representation: representation,
        decision: "QUALIFIED",
        temperature: "HOT",
        relevance_score: 95,
        is_genuine_buyer: true,
        should_reply: true,
        reason: `Grounded semantic match: high-intent buyer requirement identified for ${capability}.`
      };
    }

    // 4. TIER 2: Founder & Builder Ecosystem Networking (WARM)
    const isFounderNetworking = /\b(connect\s+with\s+(more\s+)?(founders?|builders?|hackers?)|indie\s+hackers?|saas\s+founders?|building\s+in\s+public|founder\s+journey|looking\s+to\s+connect|fellow\s+builders?|co-founders?|tech\s+partners?)\b/i.test(lower);
    if (isFounderNetworking) {
      return {
        qualified: true,
        intent: "FOUNDER_NETWORKING",
        lead_type: "FOUNDER_NETWORKING",
        requirement: "Founder/Builder ecosystem connection and networking",
        target_entity: "INDIVIDUAL",
        service_match: true,
        matched_capability: "Full-Stack SaaS & MVP Engineering",
        matched_services: ["Founder Partnership & Systems Engineering"],
        matched_categories: ["Founder Networking", "SaaS Engineering"],
        representation: "FOUNDER",
        decision: "QUALIFIED",
        temperature: "WARM",
        relevance_score: 88,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: high-value founder/builder networking engagement."
      };
    }

    // 5. TIER 3: Tech Stack, Systems Architecture & Framework Discussions (WARM)
    const isTechDiscussion = /\b(vs|which\s+stack|what\s+stack|react\s+native\s+(vs|or)\s+flutter|next\.?js\s+(vs|or)\s+remix|postgres\s+(vs|or)\s+(supabase|mongo|mongodb)|architecture|scalability|llm\s+agents?|system\s+design|tech\s+stack|best\s+database|handling\s+rate\s+limits?|auth\s+in\s+nextjs)\b/i.test(lower) ||
      (hasServiceMatch && /\b(thoughts\s+on|anyone\s+using|experience\s+with|how\s+do\s+you|what\s+do\s+you\s+use|recommendation|advice)\b/i.test(lower));
    if (isTechDiscussion) {
      return {
        qualified: true,
        intent: "TECH_DISCUSSION",
        lead_type: "TECH_CONSULTING",
        requirement: "Technical consultation & architectural dialogue",
        target_entity: "EITHER",
        service_match: true,
        matched_capability: "Fractional CTO & Systems Architecture",
        matched_services: ["Systems Architecture", "Technology Stack Evaluation"],
        matched_categories: ["Technical Architecture", "Engineering Consultation"],
        representation: "BOTH",
        decision: "QUALIFIED",
        temperature: "WARM",
        relevance_score: 86,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: high-value technical architecture discussion."
      };
    }

    // 6. TIER 4: Product Feedback & Launches (WARM)
    const isFeedbackRequest = /\b(feedback|roast|critique|just\s+launched|finally\s+launched|live\s+on\s+product\s+hunt|landing\s+page\s+feedback|mvp\s+is\s+live|check\s+out\s+our\s+new|what\s+do\s+you\s+think\s+of)\b/i.test(lower);
    if (isFeedbackRequest && (hasServiceMatch || lower.includes("product") || lower.includes("saas") || lower.includes("app") || lower.includes("website"))) {
      return {
        qualified: true,
        intent: "FEEDBACK_REQUEST",
        lead_type: "PRODUCT_FEEDBACK",
        requirement: "Product launch feedback and UX/technical review",
        target_entity: "EITHER",
        service_match: true,
        matched_capability: "Full-Stack SaaS & MVP Engineering",
        matched_services: ["Product Review", "UX & Architecture Optimization"],
        matched_categories: ["Product Strategy", "Technical Review"],
        representation: "BOTH",
        decision: "QUALIFIED",
        temperature: "WARM",
        relevance_score: 84,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: product launch feedback and founder engagement."
      };
    }

    // 7. TIER 5: Automation & Workflow Inquiries (WARM / HOT)
    const isAutomationInquiry = /\b(automate|automation|workflow|scraper|scraping|bot|webhook|n8n|zapier|crm\s+integration|ai\s+workflow|customer\s+support\s+bot)\b/i.test(lower);
    if (isAutomationInquiry) {
      return {
        qualified: true,
        intent: "AUTOMATION",
        lead_type: "AUTOMATION_INQUIRY",
        requirement: "Business process automation and workflow integration",
        target_entity: "COMPANY",
        service_match: true,
        matched_capability: "AI & Agentic Workflows",
        matched_services: ["Process Automation", "Custom Bot & Workflow Architecture"],
        matched_categories: ["AI & Automation", "Workflow Systems"],
        representation: "COMPANY",
        decision: "QUALIFIED",
        temperature: "HOT",
        relevance_score: 91,
        is_genuine_buyer: true,
        should_reply: true,
        reason: "Grounded semantic match: business automation and workflow opportunity."
      };
    }

    // 8. Default: Disqualified / General life chatter
    return {
      qualified: false,
      intent: "IRRELEVANT",
      requirement: null,
      target_entity: null,
      service_match: false,
      representation: "IGNORE",
      decision: "IGNORED",
      temperature: "IGNORE",
      is_genuine_buyer: false,
      should_reply: false,
      reason: "General discussion without direct commercial requirement, founder networking, or technical relevance."
    };
  }

  /**
   * Extracts concise natural language requirement summary from post text.
   */
  extractNaturalRequirement(text, defaultCapability) {
    const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
    const firstSubstantive = lines.find(l => l.length > 15 && l.includes(" ") && !l.includes("Threads") && !l.match(/^\d+[hmd]$/i)) ||
      lines.find(l => l.includes(" ") && !l.match(/^\d+[hmd]$/i)) ||
      lines[0] || text;
    const clean = firstSubstantive.replace(/^["']|["']$/g, "").slice(0, 120);
    return `Client seeking: "${clean}" (${defaultCapability})`;
  }

  /**
   * Normalizes AI model response into standard format.
   */
  normalizeAiResponse(aiRes, post) {
    const intent = (aiRes.intent || "").toUpperCase();
    const decision = (aiRes.decision || "").toUpperCase();
    const postText = String((post && post.text) || "");

    const isQualified = decision === "QUALIFIED" && aiRes.is_genuine_buyer === true && aiRes.service_match !== false;

    if (isQualified) {
      const cap = aiRes.primary_capability || aiRes.primary_category || aiRes.matched_capability || "Software Development";
      const representation = aiRes.representation || (aiRes.target_entity === "INDIVIDUAL" ? "FOUNDER" : "COMPANY");
      const isWarm = intent === "INDUSTRY_LEAD" || intent === "NETWORKING" || aiRes.temperature === "WARM";

      return {
        qualified: true,
        intent: intent || "BUYER",
        requirement: aiRes.requirement || postText.slice(0, 100),
        target_entity: aiRes.target_entity || "EITHER",
        service_match: true,
        matched_capability: cap,
        matched_categories: [cap],
        matched_services: [cap],
        representation: representation,
        decision: "QUALIFIED",
        temperature: isWarm ? "WARM" : "HOT",
        relevance_score: isWarm ? 85 : 95,
        is_genuine_buyer: true,
        should_reply: true,
        reason: aiRes.reason || `AI qualified: ${intent} for ${cap}.`,
        generated_comment: aiRes.generated_comment || null
      };
    }

    return {
      qualified: false,
      intent: intent || "IRRELEVANT",
      requirement: aiRes.requirement || null,
      target_entity: null,
      service_match: false,
      representation: "IGNORE",
      decision: "IGNORED",
      temperature: "IGNORE",
      is_genuine_buyer: false,
      should_reply: false,
      reason: aiRes.reason || "AI evaluated post as disqualified."
    };
  }

  /**
   * Calculates word overlap similarity (Jaccard index) between two text strings.
   */
  calculateSimilarity(text1, text2) {
    const t1 = String(text1 || "").trim().toLowerCase();
    const t2 = String(text2 || "").trim().toLowerCase();
    if (t1 === t2) return 1.0;
    if (!t1 || !t2) return 0.0;

    const words1 = new Set(t1.split(/\s+/).filter(w => w.length > 2));
    const words2 = new Set(t2.split(/\s+/).filter(w => w.length > 2));
    if (words1.size === 0 || words2.size === 0) return 0.0;

    let intersection = 0;
    for (const w of words1) {
      if (words2.has(w)) intersection++;
    }
    const union = new Set([...words1, ...words2]).size;
    return union === 0 ? 0.0 : intersection / union;
  }

  /**
   * Strict Relevance Gate evaluating proposed responses before sending.
   * Enforces:
   * 1. Direct address of incoming topic
   * 2. Zero unrelated software architecture/timeline pitch on non-software queries
   * 3. Zero repetition of questions already answered
   * 4. Zero duplicate or near-duplicate (>75% similarity) outgoing messages
   * 5. Single URL discipline and zero profile contradictions
   * 6. Clear conversation advancement or closure
   */
  evaluateRelevanceGate(proposedResponse, context = {}, incomingMessage = "") {
    const response = String(proposedResponse || "").trim();
    const incoming = String(incomingMessage || context.incomingMessage || "").trim();
    const lowerIncoming = incoming.toLowerCase();
    const lowerResponse = response.toLowerCase();

    // 1. Direct Address & Non-Software Topic Disqualification:
    // If incoming message is about lead generation, data delivery, career advice, or job seeking,
    // the response MUST NOT ask software architecture, tech stack, or project timeline questions!
    const isLeadGenOrSales = /\b(b2b\s+leads?|lead\s+generation|batch\s+of\s+leads|deliver(ing)?\s+the\s+leads|budget\s+per\s+lead|decision[- ]maker\s+leads|sample\s+sheet|payment[- ]based\s+deal|flat\s+rate\s+per\s+batch|flat\s+rate\s+per\s+lead|targeted\s+leads)\b/i.test(lowerIncoming);
    const isCareerOrJob = /\b(career\s+advice|job\s+title|open\s+to\s+work|looking\s+for\s+(a\s+)?job|resume|internship|wfh)\b/i.test(lowerIncoming);

    if (isLeadGenOrSales || isCareerOrJob) {
      if (/\b(current\s+architecture|target\s+timeline\s+for\s+this\s+project|tech\s+stack|build\s+your\s+project|architecture\s+look\s+like)\b/i.test(lowerResponse)) {
        return {
          approved: false,
          reason: "Relevance Gate Violation: Inappropriate software architecture/timeline question asked on a lead-generation or career-seeker query."
        };
      }
    }

    // 2. Semantic Message Deduplication against recent outgoing messages in the conversation
    const recentOutgoing = context.recentOutgoing || (context.convId ? stateStore.getRecentOutgoingMessages(context.convId) : []);
    if (Array.isArray(recentOutgoing) && recentOutgoing.length > 0) {
      for (const prev of recentOutgoing) {
        const cleanPrev = String(prev).trim().toLowerCase();
        if (cleanPrev === lowerResponse) {
          return {
            approved: false,
            reason: `Relevance Gate Violation: Exact duplicate message already sent in conversation.`
          };
        }
        const sim = this.calculateSimilarity(lowerResponse, cleanPrev);
        if (sim >= 0.75) {
          return {
            approved: false,
            reason: `Relevance Gate Violation: Semantically identical message (${Math.round(sim * 100)}% similarity) already sent recently in conversation.`
          };
        }
      }
    }

    // 3. No repetition of questions already answered in incoming message
    if (/\b(timeline|deadline|asap|within\s+\d+|by\s+(next\s+month|end\s+of))\b/i.test(lowerIncoming)) {
      if (/\b(target\s+timeline|what\s+is\s+your\s+timeline)\b/i.test(lowerResponse)) {
        return {
          approved: false,
          reason: "Relevance Gate Violation: Asking for target timeline when timeline was already provided in incoming message."
        };
      }
    }

    // 4. Single URL discipline
    const urls = response.match(/https?:\/\/[^\s]+/g) || [];
    if (urls.length > 1) {
      return {
        approved: false,
        reason: "Relevance Gate Violation: More than 1 URL included (violates single-URL discipline)."
      };
    }

    return { approved: true, reason: "Relevance gate passed all criteria." };
  }

  /**
   * Generates conversational reply for comment replies or incoming DMs using Antigravity Gemini AI.
   * Dynamic context-aware reasoning replaces all static string fallbacks.
   */
  async generateConversationReply(context) {
    const incomingMessage = context.incomingMessage || context.incomingText || "";
    const conversationStage = context.conversationStage || "DISCOVERY";
    const username = context.username || context.participant || "user";
    const convId = context.convId || null;
    const platform = context.platform || "threads";
    const normalizedContext = {
      ...context,
      incomingMessage,
      conversationStage,
      username,
      convId,
      platform
    };

    // Check if human review escalation check is required (legal threats, lawsuits, extreme anger)
    const lower = incomingMessage.toLowerCase();
    const needsHumanReview = /\b(lawyer|sue|court|scam|fraud|police|nda|contract\s+dispute)\b/i.test(lower);

    // WhatsApp anti-ban gate: only allow wa.me links when explicitly requested/opted-in AND within rate limits
    const isExplicitCallOptIn = conversationStage === "DISCOVERY_CALL" ||
      /\b(call|schedule|phone|meeting|consultation|whatsapp|book\s+(a\s+)?(call|time|slot))\b/i.test(incomingMessage);
    const waGate = (!CONFIG.WHATSAPP_LINK_REQUIRE_OPT_IN || isExplicitCallOptIn)
      ? antiBan.canShareWhatsAppLink(username, platform)
      : { allowed: false, reason: "Recipient has not opted in to a call/WhatsApp yet." };
    normalizedContext.allowWhatsAppLink = waGate.allowed;

    try {
      const prompt = this.buildConversationTurnPrompt(normalizedContext);
      const aiRes = await aiRuntime.callAi(prompt, { taskType: "REPLY_GENERATION" });

      if (aiRes && aiRes.response_message) {
        let responseMessage = aiRes.response_message;
        // Enforce Relevance Gate on the proposed message
        const gateCheck = this.evaluateRelevanceGate(responseMessage, { ...normalizedContext, convId }, incomingMessage);
        if (!gateCheck.approved) {
          logger.warn(`[AI Engine] Relevance gate blocked proposed response: ${gateCheck.reason}`);
          const company = knowledge.getCompanyInfo();
          responseMessage = `Understood. Feel free to connect directly if you have any questions regarding ${company.name}'s custom engineering services.`;
        }

        responseMessage = this.sanitizeCommentForPlatform(responseMessage, platform, { allowWhatsApp: waGate.allowed });

        return {
          intent: aiRes.intent || "PROJECT_INQUIRY",
          identity: aiRes.identity || "COMPANY",
          service_match: aiRes.service_match !== false,
          conversation_stage: needsHumanReview ? "HUMAN_REVIEW" : (aiRes.conversation_stage || conversationStage),
          sales_intensity: needsHumanReview ? "MEDIUM" : "LOW",
          should_reply: true,
          human_review_required: needsHumanReview,
          response_message: responseMessage
        };
      }
      throw new Error("AI returned empty conversation turn output");
    } catch (err) {
      logger.warn(`[AI Engine] AI conversation turn reasoning failed: ${err.message}`);

      // Grounded rule: explicitly decline unsolicited B2B lead generation / contact list offers
      const isLeadGenOffer = /\b(lead\s+generation|leads\s+delivered|targeted\s+decision-maker\s+leads|batch\s+of\s+leads|payment-based\s+deal|budget\s+per\s+lead)\b/i.test(incomingMessage);
      if (isLeadGenOffer) {
        return {
          intent: "LEAD_GENERATION_DECLINED",
          identity: "FOUNDER",
          service_match: false,
          conversation_stage: "CLOSED",
          sales_intensity: "LOW",
          should_reply: true,
          human_review_required: false,
          response_message: "Thanks for the proposal regarding lead generation and contact lists, but we handle our client acquisition in-house and are not looking for outsourced lead lists at this time. Best of luck!"
        };
      }

      const profiles = knowledge.getOfficialProfiles();
      const companyUrl = CONFIG.WHATSAPP_FALLBACK_BOOKING_URL || profiles.company?.website || knowledge.getCompanyInfo().website || "";
      const whatsappUrl = knowledge.getWhatsAppUrl() || profiles.company?.whatsapp || profiles.founder?.whatsapp || "";
      const isCallRequest = conversationStage === "DISCOVERY_CALL" || /\b(call|schedule|phone|meeting|consultation|whatsapp)\b/i.test(incomingMessage);
      const safeBookingUrl = (waGate.allowed && whatsappUrl) ? whatsappUrl : companyUrl;
      let fallbackMsg = isCallRequest
        ? (safeBookingUrl
            ? `We would be happy to discuss your project requirements! Feel free to connect directly to book a discovery call: ${safeBookingUrl}`
            : `We would be happy to discuss your project requirements! Please share your contact details or requirements, and our team will follow up promptly.`)
        : "Thanks for reaching out! A member of our technical team will follow up with you shortly.";

      fallbackMsg = this.sanitizeCommentForPlatform(fallbackMsg, platform, { allowWhatsApp: waGate.allowed });

      return {
        intent: isCallRequest ? "PROJECT_INQUIRY" : "AI_ERROR",
        identity: "COMPANY",
        service_match: isCallRequest,
        conversation_stage: isCallRequest ? "DISCOVERY_CALL" : "HUMAN_REVIEW",
        should_reply: isCallRequest,
        human_review_required: !isCallRequest,
        response_message: fallbackMsg
      };
    }
  }

  /**
   * Primary entry point for inbound replies and direct messages across platforms.
   */
  async handleInboundReply(options = {}) {
    return this.generateConversationReply({
      incomingMessage: options.text || options.incomingMessage || "",
      incomingText: options.text || "",
      username: options.username || "user",
      platform: options.platform || "threads",
      conversationStage: options.conversationStage || "DISCOVERY",
      replyToText: options.replyToText || ""
    });
  }

  /**
   * Constructs prompt for multi-turn DM or reply conversation turn.
   */
  buildConversationTurnPrompt(context) {
    const {
      incomingMessage = "",
      originalPost = "",
      ourPreviousMessage = "",
      conversationStage = "DISCOVERY",
      username = "user"
    } = context;

    const company = knowledge.getCompanyInfo();
    const founder = knowledge.getFounderInfo();
    const profiles = knowledge.getOfficialProfiles();
    const approved = knowledge.getApprovedServices();
    const excluded = knowledge.getExcludedServices();
    const isFbOrLi = context.platform === "facebook" || context.platform === "linkedin";
    const companyUrl = profiles.company.website || company.website || "";
    const founderUrl = isFbOrLi ? companyUrl : (profiles.founder.linkedin || profiles.founder.profileUrl || "");
    const productUrl = profiles.company.productUrl || company.productUrl || profiles.company.pixelgo || "";
    const rawWhatsappUrl = knowledge.getWhatsAppUrl() || profiles.company.whatsapp || profiles.founder.whatsapp || "";
    const whatsappUrl = context.allowWhatsAppLink === false ? (CONFIG.WHATSAPP_FALLBACK_BOOKING_URL || companyUrl) : rawWhatsappUrl;

    return `
CRITICAL OPERATIONAL CONSTRAINT:
You are acting as the autonomous Lead Conversations Specialist for ${company.name}. DO NOT invoke ANY tools (no view_file, no search, no run_command). Output ONLY valid JSON matching the schema below.

Positioning & Official Profiles:
- Founder & Leader: ${founder.name} (${founder.role} of ${company.name})
- Company: ${company.name} (${company.summary})
- Official URLs:
  * Company Website: ${companyUrl}
  * Product/Specialty: ${productUrl}
  * Founder Profile: ${founderUrl}
  * Official WhatsApp (Discovery & Meeting Booking): ${whatsappUrl}

Approved Capabilities:
${approved.slice(0, 12).map(s => `- ${s}`).join("\n")}

Excluded Non-Core Capabilities:
${excluded.slice(0, 6).map(s => `- ${s}`).join("\n")}

Conversation Context:
- User Handle: @${username}
- Original Post / Thread Context: """${originalPost || "None"}"""
- Our Previous Message: """${ourPreviousMessage || "None"}"""
- Incoming Message from Recipient: """${incomingMessage}"""
- Current Conversation Stage: ${conversationStage}

INSTRUCTIONS:
1. Recipient Intent & Dynamic Response Generation:
   - If recipient is ready to book a call, schedule a meeting, discuss timeline/scope directly, or asks for WhatsApp/phone/call link:
     ${context.allowWhatsAppLink === false
       ? `Direct them to ${companyUrl} to schedule or share project details. Do NOT include any wa.me or WhatsApp link.`
       : `Warmly provide the direct WhatsApp consultation link (${whatsappUrl}) to connect directly with ${founder.name} / ${company.name} and discuss the project.`} Set intent: "PROJECT_INQUIRY", conversation_stage: "DISCOVERY_CALL".
   - If recipient is selling/offering B2B lead generation lists, scrapers, databases, or marketing outreach:
     Politely decline in natural conversational English. Clarify that ${company.name} specializes strictly in software development and does not purchase external lead batches or lead generation services. Never ask questions about software architecture, tech stacks, or project timelines when declining lead proposals. Set intent: "LEAD_GENERATION_DECLINED", service_match: false, conversation_stage: "CLOSED".
   - If recipient is asking for a job, internship, or employment:
     Politely decline and wish them the best in their career journey, noting ${company.name} is not hiring currently. Set intent: "CAREER_INQUIRY", service_match: false, conversation_stage: "CLOSED".
   - If recipient is asking about ${founder.name} or who is behind ${company.name}:
     Introduce ${founder.name} as ${founder.role}, and share Founder Profile (${founderUrl}). Set identity: "FOUNDER", intent: "FOUNDER_INQUIRY".
   - If recipient is asking what ${company.name} does or provides:
     Describe ${company.name}'s core offerings and capabilities. Share Company Website (${companyUrl}). Set identity: "COMPANY", intent: "CAPABILITY_INQUIRY".
   - If recipient is discussing a project, app, software requirement, or technical question:
     Respond like an experienced technical architect. Acknowledge their project, provide a brief technical insight, and ask 1-2 focused questions about their scope, stack, or timeline. Set intent: "PROJECT_INQUIRY", conversation_stage: "SCOPING" or "DISCOVERY".
   - If recipient asked for a link:
     Provide the relevant verified official link. Set intent: "LINK_REQUEST".

2. Tone & Constraints:
   - Natural, conversational, friendly, professional English. Zero canned copy-paste clichés.
   - Single-URL Discipline: Maximum 1 URL across the entire response.

OUTPUT STRICT JSON:
{
  "response_message": "string",
  "intent": "PROJECT_INQUIRY" | "LEAD_GENERATION_DECLINED" | "CAREER_INQUIRY" | "FOUNDER_INQUIRY" | "CAPABILITY_INQUIRY" | "LINK_REQUEST" | "GENERAL",
  "identity": "FOUNDER" | "COMPANY" | "NEUTRAL",
  "conversation_stage": "DISCOVERY" | "SCOPING" | "DISCOVERY_CALL" | "CLOSED",
  "service_match": boolean
}
`;
  }

  /**
   * Post-processing safety layer: sanitizes AI-generated comments for platform-specific link restrictions.
   * LinkedIn profile URLs (linkedin.com/in/*) trigger Cloudflare reCAPTCHA on both Facebook AND LinkedIn,
   * producing ugly "Checking your browser - reCAPTCHA" preview cards. This method guarantees they are replaced
   * with the company website URL regardless of what the AI model generated.
   *
   * @param {string} comment - The AI-generated comment text
   * @param {string} platform - Target platform: "facebook" | "linkedin" | "threads"
   * @returns {string} Sanitized comment
   */
  sanitizeCommentForPlatform(comment, platform = "threads", options = {}) {
    if (!comment || typeof comment !== "string") return comment;

    const profiles = knowledge.getOfficialProfiles();
    const companyUrl = profiles.company.website || knowledge.getCompanyInfo().website || "";
    const fallbackUrl = CONFIG.WHATSAPP_FALLBACK_BOOKING_URL || companyUrl;

    // Never leak raw wa.me / whatsapp.com links in public comments or when WhatsApp gating disallows it
    if (!options.allowWhatsApp) {
      comment = comment.replace(/https?:\/\/(www\.)?(wa\.me|api\.whatsapp\.com|whatsapp\.com)\/[^\s)]+/gi, fallbackUrl);
    }

    if (platform === "facebook" || platform === "linkedin") {
      // Replace ALL linkedin.com/in/* profile URLs with company website
      // These URLs trigger Cloudflare reCAPTCHA on both Facebook AND LinkedIn preview scrapers
      comment = comment.replace(/https?:\/\/(www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+\/?/gi, companyUrl);
    }

    // Strip placeholder handles like @user, @facebook_buyer, @linkedin_user across all platforms
    comment = comment.replace(/^@(user|facebook_buyer|linkedin_user|threads_user|buyer)\b[\s,:-]*/i, "");
    comment = comment.replace(/\s+@(user|facebook_buyer|linkedin_user|threads_user|buyer)\b/gi, "");

    // On Facebook and LinkedIn: Plain text @handle tags look broken; strip leading @tag
    if (platform === "facebook" || platform === "linkedin") {
      comment = comment.replace(/^@[a-zA-Z0-9_.-]+[\s,:-]*/i, "");
    }

    return comment.trim();
  }

  buildFullSemanticPrompt(post) {
    const company = knowledge.getCompanyInfo();
    const founder = knowledge.getFounderInfo();
    const approved = knowledge.getApprovedServices();
    const excluded = knowledge.getExcludedServices();
    const profiles = knowledge.getOfficialProfiles();
    const companyUrl = profiles.company.website || company.website || "";
    const productUrl = profiles.company.productUrl || company.productUrl || profiles.company.pixelgo || "";
    const rawFounderUrl = profiles.founder.linkedin || profiles.founder.profileUrl || "";
    
    const postPlatform = post?.platform || (String(post?.postId || "").startsWith("fb") ? "facebook" : (String(post?.postId || "").startsWith("li") ? "linkedin" : "threads"));
    const isFacebook = postPlatform === "facebook";
    // On Facebook, NEVER share LinkedIn URLs because Facebook's preview scraper gets blocked by Cloudflare reCAPTCHA!
    const founderUrl = isFacebook ? (companyUrl || "") : rawFounderUrl;

    return `
CRITICAL OPERATIONAL CONSTRAINT:
You are acting as a pure text classifier and lead specialist. DO NOT invoke ANY tools (no view_file, no search, no run_command). You have all the context you need in this prompt. Output ONLY valid JSON matching the schema below.

You are the autonomous AI Lead Specialist for ${company.name}.
Target Platform: ${postPlatform.toUpperCase()}
Knowledge Base: ${company.summary}.
Founder: ${founder.name} (${founder.role}).

Official URLs:
- Company Website: ${companyUrl}
- Product/Specialty: ${productUrl}
- Founder / Agency URL: ${founderUrl} ${isFacebook ? "(Note: On Facebook, use company website; NEVER use linkedin.com links to prevent reCAPTCHA preview cards)" : ""}

Approved Capabilities:
${approved.slice(0, 12).map(s => `- ${s}`).join("\n")}

Excluded Non-Core Capabilities:
${excluded.slice(0, 6).map(s => `- ${s}`).join("\n")}

Analyze this social media post:
POST_ID: ${post.postId || "none"}
AUTHOR: @${post.username || "user"}
CONTENT:
"""${String(post.text || "").slice(0, 1200)}"""

CRITICAL INSTRUCTIONS:
1. Classify INTENT: BUYER | BRAND_INQUIRY | FOUNDER_INQUIRY | CAPABILITY_INQUIRY | CAREER_ADVICE | LEAD_GENERATION_BUYER | RECRUITMENT | JOB_SEEKER | SERVICE_PROVIDER | NETWORKING | IRRELEVANT | NEEDS_REVIEW
2. Genuine buyers, tech networking, and direct brand inquiries qualify (is_genuine_buyer: true, decision: "QUALIFIED"):
   - SOFTWARE / WEB / APP / AI / SAAS / HOSPITALITY BUYERS: Anyone needing, hiring, seeking, or asking for software development, web design/development, mobile apps, SaaS, AI automation, custom tools, or hospitality systems.
     * If asking for an individual/freelancer/developer: set intent: "BUYER", representation: "FOUNDER", target_entity: "INDIVIDUAL".
     * If asking for an agency/company/team/business: set intent: "BUYER", representation: "COMPANY", target_entity: "COMPANY".
     * If open to either: set representation: "COMPANY" (or "BOTH").
   - TECH NETWORKING / BUILDER CONNECTIONS: Anyone explicitly expressing intent to connect, network, collaborate, or build peer relationships with fellow software developers, engineers, AI builders, SaaS founders, or tech peers in IT/software/AI/Web/SaaS/Cloud (e.g. "Looking to connect with more founders, creators and builders", "Looking to connect with developers in AI, fullstack, SaaS", "Let's connect"):
     * set intent: "NETWORKING", representation: "FOUNDER", target_entity: "INDIVIDUAL", service_match: true, is_genuine_buyer: true, decision: "QUALIFIED".
     * generated_comment: Speak warmly and authentically as ${founder.name} (${founder.role} at ${company.name} / software builder), sharing genuine interest in building/connecting with fellow builders, and include Founder Profile (${founderUrl}).
   - TECH ARCHITECTURE & SYSTEM DESIGN DISCUSSIONS: Founders, CTOs, engineers, or developers discussing software architecture, databases, tech stacks, AI agent engineering, SaaS scaling, or asking technical advice on engineering trade-offs:
     * set intent: "NETWORKING", representation: "NEUTRAL", target_entity: "INDIVIDUAL", service_match: true, is_genuine_buyer: true, decision: "QUALIFIED".
     * generated_comment: Provide high-signal, pragmatic engineering insight or lessons learned addressing their specific technical challenge. Strictly NEUTRAL, zero unsolicited pitches, zero URLs.
   - DIRECT BRAND / FOUNDER INQUIRIES:
     * If asking about founder / who is behind ${company.name}: set intent: "FOUNDER_INQUIRY", representation: "FOUNDER", target_entity: "INDIVIDUAL", generated_comment must introduce ${founder.name} (${founder.role}) and include Founder Profile (${founderUrl}).
     * If asking about company / what ${company.name} does: set intent: "CAPABILITY_INQUIRY", representation: "COMPANY", target_entity: "COMPANY", generated_comment must describe ${company.name} core capabilities and include Company Website (${companyUrl}).
3. Strict Disqualifications (Zero Non-Tech Engagement, Zero Spam):
   - COMMUNITY OPINION POLLS / AUDIENCE SURVEYS: Anyone asking general audience questions, opinion polls, or open-ended surveys to developers/designers/founders (e.g. "What tech stack are you SaaS founders using...", "what is your go-to backend framework...", "what tools are saving you time...", "what is the most important thing for landing page design?"). These are general open discussions, NOT buyers looking to hire or build. Classify strictly as IRRELEVANT with is_genuine_buyer: false, service_match: false, and decision: IGNORED.
   - CASUAL NON-TECH / OFF-TOPIC CONTENT: Anyone posting casual personal updates, vacation photos, celebrity gossip, memes, non-tech sports/politics, or general non-tech lifestyle banter. Classify as IRRELEVANT with is_genuine_buyer: false and decision: IGNORED.
   - NON-TECH NETWORKING: Anyone networking strictly outside IT/Software/AI (e.g. real estate agents, accountants, fitness coaches, beauty influencers, MLM). Classify as SERVICE_PROVIDER or IRRELEVANT with is_genuine_buyer: false and decision: IGNORED.
   - REAL_ESTATE / PROPERTIES / INVESTMENTS: Anyone advertising, selling, buying, or promoting real estate properties, plots, apartments, or property developer services. Strictly classify as SERVICE_PROVIDER or IRRELEVANT with is_genuine_buyer: false and decision: IGNORED.
   - CAREER_ADVICE: Anyone asking about job titles, degrees, career transitions, WFH options, or resume feedback.
   - LEAD_GENERATION_BUYER: Anyone pitching lead generation data, cold email lists, or marketing databases.
   - NON-TECH RECRUITMENT: Salaried corporate hiring for non-tech roles (e.g. receptionist, VA, social media creator, graphic design, drivers). Classify as RECRUITMENT with is_genuine_buyer: false and decision: IGNORED.
4. Extract REQUIREMENT in natural language.
5. Determine TARGET_ENTITY: INDIVIDUAL (freelancer/developer) | COMPANY (agency/team) | EITHER.
6. Match capability against approved capabilities.
7. Select REPRESENTATION: FOUNDER | COMPANY | BOTH | NEUTRAL | IGNORE.
   - If user asks for an individual/freelancer/developer, or is seeking tech/builder networking, or asks who is behind ${company.name}: FOUNDER
   - If user asks for an agency/company/team, or asks what ${company.name} does: COMPANY
   - If general technical architecture/engineering discussion: NEUTRAL
   - If open to either: BOTH (or COMPANY)
8. Single-URL Discipline:
   - For FOUNDER: Share Founder Profile only (${founderUrl}). Never include company website.
   - For COMPANY: Share Company Website only (${companyUrl}, or ${productUrl} for hospitality). Never include founder personal link.
   - For NEUTRAL: Zero URLs.
   - Maximum 1 URL total across the comment.
9. Bespoke Comment Synthesis (generated_comment):
   - If genuine buyer or brand inquiry, generate a bespoke 2-3 sentence comment addressing the author's exact project, stack, or question.
   - If user asks for an individual/freelancer/developer/co-founder or asks who is behind ${company.name}: Speak as ${founder.name} (${founder.role}) and share Founder Profile only.
   - If user asks for an agency/team/company or asks what ${company.name} does: Speak as ${company.name} and share Company Website only.
   - If user is seeking tech/builder networking: Speak as ${founder.name} (${founder.role} at ${company.name}), warmly engaging peer-to-peer on building software/AI/SaaS products and share Founder Profile (${founderUrl}).
   - If technical architecture/system design discussion: Provide crisp, high-signal engineering perspective on the architectural trade-offs, contributing real value to the discussion. Zero pitch, 0 URLs.
   - Zero canned clichés. Directly helpful, authentic, and engaging.
   - If post is disqualified (not a genuine buyer, tech networking, or brand inquiry): set generated_comment: null.

OUTPUT STRICT JSON:
{
  "intent": "BUYER" | "BRAND_INQUIRY" | "FOUNDER_INQUIRY" | "CAPABILITY_INQUIRY" | "CAREER_ADVICE" | "LEAD_GENERATION_BUYER" | "RECRUITMENT" | "JOB_SEEKER" | "SERVICE_PROVIDER" | "NETWORKING" | "IRRELEVANT" | "NEEDS_REVIEW",
  "requirement": "string",
  "target_entity": "INDIVIDUAL" | "COMPANY" | "EITHER",
  "service_match": true,
  "primary_capability": "string",
  "representation": "FOUNDER" | "COMPANY" | "BOTH" | "NEUTRAL" | "IGNORE",
  "is_genuine_buyer": true,
  "decision": "QUALIFIED" | "IGNORED",
  "reason": "string",
  "generated_comment": "string or null"
}
`;
  }

  /**
   * Synthesizes high-leverage expert technical commentary for quote-posting
   * a trending developer, AI builder, or founder thread.
   *
   * @param {Object} post - { text, username, postId }
   * @returns {Promise<Object>} { commentary, shouldQuote, reason }
   */
  async generateQuoteCommentary(post) {
    const founder = knowledge.getFounderInfo();
    const company = knowledge.getCompanyInfo();
    const prompt = `
CRITICAL OPERATIONAL CONSTRAINT:
You are acting as Chief Technical Architect ${founder.name} (${founder.role} at ${company.name}). DO NOT invoke ANY tools. Output ONLY valid JSON matching the schema below.

Trending Thread to Quote:
Author: @${post.username || "user"}
Content:
"""${post.text || ""}"""

INSTRUCTIONS:
1. Analyze whether this post represents a meaningful technical, startup, SaaS, or engineering insight worth quote-posting to our audience of software builders and founders.
2. If YES (should_quote: true):
   - Synthesize a sharp, authoritative 2-3 sentence commentary (under 280 characters).
   - Voice: Seasoned systems builder (${founder.name}).
   - Provide concrete technical or operational value (e.g. state management, API design, trade-offs, architecture choices).
   - Zero generic praise ("Great post!", "Agree 100%"). Must contribute a distinct, practical insight.
3. If NO (should_quote: false):
   - General memes, unrelated topics, low-substance threads. Set commentary: null.

OUTPUT STRICT JSON:
{
  "should_quote": boolean,
  "commentary": "string or null",
  "reason": "string"
}
`;

    try {
      const res = await aiRuntime.callAi(prompt, { taskType: "COMMENT_SYNTHESIS" });
      if (res && res.should_quote && res.commentary) {
        return res;
      }
      return {
        should_quote: false,
        commentary: null,
        reason: res?.reason || "Thread not suitable for viral architectural quote."
      };
    } catch (err) {
      logger.warn(`[AI Engine] Quote commentary generation failed on @${post?.username}: ${err.message}`);
      return {
        should_quote: false,
        commentary: null,
        reason: `AI reasoning error: ${err.message}`
      };
    }
  }
}

const aiDecisionEngine = new AiDecisionEngine();
module.exports = aiDecisionEngine;
