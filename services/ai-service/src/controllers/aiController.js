const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const { computeExpiresAt } = require('../models/Conversation');
const Message = require('../models/Message');
const { DEFAULT_SPECIALIZATIONS, getAiConfig } = require('../config/env');
const { generateHealthResponse } = require('../services/llmService');
const { applySafetyLayer } = require('../services/safetyService');
const { getDoctorRecommendations } = require('../services/recommendationService');

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function deriveSafeConversationTitle(assessment) {
  if (assessment?.emergencyWarningDetected) {
    return 'Urgent Guidance';
  }
  const primarySpec = assessment?.recommendedSpecializations?.[0];
  if (primarySpec) {
    return `${primarySpec} Guidance`.slice(0, 100);
  }
  return 'Health Navigation Chat';
}

function buildAssessmentSummary(assessment) {
  return {
    urgency: assessment.urgency,
    recommendedSpecializations: assessment.recommendedSpecializations || [],
    recommendDoctor: Boolean(assessment.recommendDoctor),
    emergencyWarningDetected: Boolean(assessment.emergencyWarningDetected),
  };
}

async function createConversation(req, res, next) {
  try {
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const title = rawTitle ? rawTitle.slice(0, 100) : 'New Health Chat';

    const conversation = await Conversation.create({
      userId: req.user.userId,
      title,
      status: 'ACTIVE',
      expiresAt: computeExpiresAt(),
    });

    return res.status(201).json({
      success: true,
      conversation,
    });
  } catch (err) {
    return next(err);
  }
}

async function listConversations(req, res, next) {
  try {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const filter = { userId: req.user.userId };

    if (req.query.status === 'ACTIVE' || req.query.status === 'ARCHIVED') {
      filter.status = req.query.status;
    }

    const [conversations, total] = await Promise.all([
      Conversation.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Conversation.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      conversations,
      pagination: {
        page,
        limit,
        total,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getConversation(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      userId: req.user.userId,
    }).lean();

    if (!conversation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const messages = await Message.find({
      conversationId: conversation._id,
      userId: req.user.userId,
    })
      .sort({ createdAt: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      conversation,
      messages,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateConversation(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const updates = {};
    if (typeof req.body?.title === 'string') {
      const trimmed = req.body.title.trim();
      if (!trimmed) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Conversation title cannot be empty.',
        });
      }
      updates.title = trimmed.slice(0, 100);
    }

    if (req.body?.status !== undefined) {
      if (req.body.status !== 'ACTIVE' && req.body.status !== 'ARCHIVED') {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid conversation status.',
        });
      }
      updates.status = req.body.status;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'No valid fields provided to update.',
      });
    }

    updates.expiresAt = computeExpiresAt();

    const conversation = await Conversation.findOneAndUpdate(
      { _id: id, userId: req.user.userId },
      { $set: updates },
      { new: true }
    ).lean();

    if (!conversation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    return res.status(200).json({
      success: true,
      conversation,
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteConversation(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const deleted = await Conversation.findOneAndDelete({
      _id: id,
      userId: req.user.userId,
    }).lean();

    if (!deleted) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    await Message.deleteMany({
      conversationId: deleted._id,
      userId: req.user.userId,
    });

    return res.status(200).json({
      success: true,
      message: 'Conversation deleted.',
    });
  } catch (err) {
    return next(err);
  }
}

async function postMessage(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const config = getAiConfig();
    const rawContent = req.body?.content;
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Message content is required.',
      });
    }

    const content = rawContent.trim();
    if (content.length > config.maxMessageLength) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `Message content must not exceed ${config.maxMessageLength} characters.`,
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      userId: req.user.userId,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const priorMessages = await Message.find({
      conversationId: conversation._id,
      userId: req.user.userId,
    })
      .sort({ createdAt: -1 })
      .limit(Math.max(0, config.maxContextMessages - 1))
      .lean();

    const contextMessages = [
      ...priorMessages.reverse().map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content },
    ];

    const llmResponse = await generateHealthResponse({
      messages: contextMessages,
      availableSpecializations: DEFAULT_SPECIALIZATIONS,
    });

    const safeAssessment = applySafetyLayer({
      userText: content,
      llmResponse,
      availableSpecializations: DEFAULT_SPECIALIZATIONS,
    });

    let recommendationsResult = {
      status:
        safeAssessment.emergencyWarningDetected || safeAssessment.urgency === 'URGENT_CARE'
          ? 'SUPPRESSED_BY_URGENCY'
          : 'NONE_REQUESTED',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
    };

    if (
      safeAssessment.recommendDoctor &&
      !safeAssessment.emergencyWarningDetected &&
      safeAssessment.urgency !== 'URGENT_CARE'
    ) {
      try {
        recommendationsResult = await getDoctorRecommendations({
          specializations: safeAssessment.recommendedSpecializations,
          urgency: safeAssessment.urgency,
          emergencyWarningDetected: safeAssessment.emergencyWarningDetected,
          location: req.body?.location || null,
          demoRankingMode: req.body?.demoRankingMode,
          timezoneOffset: req.body?.timezoneOffset,
        });
      } catch {
        recommendationsResult = {
          status: 'UNAVAILABLE',
          recommendations: [],
          totalCandidates: 0,
          hasMore: false,
        };
      }
    }

    const nextExpiresAt = computeExpiresAt(config.retentionDays);

    const userMessage = await Message.create({
      conversationId: conversation._id,
      userId: req.user.userId,
      role: 'user',
      content,
      expiresAt: nextExpiresAt,
    });

    const formatAssistantContent = (a) => {
      const parts = [String(a.message || '').trim()];
      if (Array.isArray(a.possibleCauses) && a.possibleCauses.length > 0 && !parts[0].includes(a.possibleCauses[0])) {
        parts.push(`\n**Possible causes:**\n${a.possibleCauses.map((c) => `- ${c}`).join('\n')}`);
      }
      if (Array.isArray(a.nextSteps) && a.nextSteps.length > 0 && !parts[0].includes(a.nextSteps[0])) {
        parts.push(`\n**What you can do:**\n${a.nextSteps.map((s) => `- ${s}`).join('\n')}`);
      }
      if (Array.isArray(a.followUpQuestions) && a.followUpQuestions.length > 0 && !parts[0].includes(a.followUpQuestions[0])) {
        parts.push(`\n**Helpful follow-up questions:**\n${a.followUpQuestions.map((q) => `- ${q}`).join('\n')}`);
      }
      return parts.filter(Boolean).join('\n');
    };

    const formattedContent = formatAssistantContent(safeAssessment);

    const assistantMessage = await Message.create({
      conversationId: conversation._id,
      userId: req.user.userId,
      role: 'assistant',
      content: formattedContent,
      assessment: buildAssessmentSummary(safeAssessment),
      recommendationIds: (recommendationsResult.recommendations || []).map((r) => r.doctorId),
      expiresAt: nextExpiresAt,
    });

    if (conversation.title === 'New Health Chat') {
      conversation.title = deriveSafeConversationTitle(safeAssessment);
    }
    conversation.expiresAt = nextExpiresAt;
    await conversation.save();

    return res.status(201).json({
      success: true,
      conversation,
      userMessage,
      assistantMessage,
      assessment: safeAssessment,
      recommendations: recommendationsResult,
    });
  } catch (err) {
    return next(err);
  }
}

async function postTemporaryMessage(req, res, next) {
  try {
    const config = getAiConfig();
    const rawContent = req.body?.content;
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Message content is required.',
      });
    }

    const content = rawContent.trim();
    if (content.length > config.maxMessageLength) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `Message content must not exceed ${config.maxMessageLength} characters.`,
      });
    }

    const historyInput = Array.isArray(req.body?.history) ? req.body.history : [];
    const contextMessages = [
      ...historyInput
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-(config.maxContextMessages - 1))
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, config.maxMessageLength),
        })),
      { role: 'user', content },
    ];

    const llmResponse = await generateHealthResponse({
      messages: contextMessages,
      availableSpecializations: DEFAULT_SPECIALIZATIONS,
    });

    const safeAssessment = applySafetyLayer({
      userText: content,
      llmResponse,
      availableSpecializations: DEFAULT_SPECIALIZATIONS,
    });

    return res.status(200).json({
      success: true,
      temporary: true,
      assessment: safeAssessment,
    });
  } catch (err) {
    return next(err);
  }
}

function extractLocationFromRequest(req) {
  if (req.body?.location && typeof req.body.location === 'object') {
    return req.body.location;
  }
  const q = req.query || {};
  if (q.mode || q.cityId || q.city || q.stateCode || q.state || (q.lat && q.lng)) {
    return {
      mode: q.mode,
      cityId: q.cityId,
      city: q.city,
      stateCode: q.stateCode,
      state: q.state,
      lat: q.lat,
      lng: q.lng,
    };
  }
  return null;
}

async function getConversationRecommendations(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      userId: req.user.userId,
    }).lean();

    if (!conversation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Conversation not found.',
      });
    }

    const latestAssistantMsg = await Message.findOne({
      conversationId: conversation._id,
      userId: req.user.userId,
      role: 'assistant',
      assessment: { $exists: true },
    })
      .sort({ createdAt: -1 })
      .lean();

    if (!latestAssistantMsg || !latestAssistantMsg.assessment) {
      return res.status(200).json({
        success: true,
        status: 'NO_ASSESSMENT_YET',
        recommendations: [],
        totalCandidates: 0,
        hasMore: false,
      });
    }

    const { assessment } = latestAssistantMsg;
    const location = extractLocationFromRequest(req);
    const offset = req.body?.offset ?? req.query?.offset ?? 0;
    const limit = req.body?.limit ?? req.query?.limit;
    const demoRankingMode = req.body?.demoRankingMode ?? (req.query?.demoRankingMode === 'true' ? true : undefined);
    const timezoneOffset = req.body?.timezoneOffset ?? req.query?.timezoneOffset;

    try {
      const result = await getDoctorRecommendations({
        specializations: assessment.recommendedSpecializations || [],
        urgency: assessment.urgency,
        emergencyWarningDetected: assessment.emergencyWarningDetected,
        location,
        offset,
        limit,
        demoRankingMode,
        timezoneOffset,
      });

      return res.status(200).json({
        success: true,
        ...result,
      });
    } catch {
      return res.status(200).json({
        success: true,
        status: 'UNAVAILABLE',
        recommendations: [],
        totalCandidates: 0,
        hasMore: false,
      });
    }
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  deriveSafeConversationTitle,
  createConversation,
  listConversations,
  getConversation,
  updateConversation,
  deleteConversation,
  postMessage,
  postTemporaryMessage,
  getConversationRecommendations,
};
