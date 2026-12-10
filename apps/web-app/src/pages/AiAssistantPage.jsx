import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  Info,
  MapPin,
  Menu,
  RefreshCw,
  Send,
} from 'lucide-react';
import Navbar from '../components/Navbar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useLocation } from '../context/LocationContext.jsx';
import AiChatSidebar from '../components/ai/AiChatSidebar.jsx';
import AiWelcomeScreen from '../components/ai/AiWelcomeScreen.jsx';
import EmergencyAlert from '../components/ai/EmergencyAlert.jsx';
import DoctorRecommendationCard from '../components/ai/DoctorRecommendationCard.jsx';
import { SanitizedMarkdown } from '../utils/markdownSanitizer.jsx';
import {
  AI_DISCLAIMER_TEXT,
  AI_DISCLOSURE_STORAGE_KEY,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  refreshRecommendations,
  sendMessage,
} from '../utils/aiApi.js';
import '../components/ai/ai.css';

function getLocationDisplayLabel(location) {
  if (!location || location.mode === 'UNSELECTED') return 'No location selected';
  if (location.mode === 'GPS') return location.city || 'Current GPS location';
  if (location.mode === 'CITY') return location.city || 'Selected city';
  if (location.mode === 'STATE') return location.state || 'Selected state';
  return 'Selected location';
}

export default function AiAssistantPage() {
  const { accessToken, refreshAccessToken } = useAuth();
  const auth = { accessToken, refreshAccessToken };

  let locContext = null;
  try {
    locContext = useLocation();
  } catch {
    locContext = null;
  }
  const location = locContext?.location || { mode: 'UNSELECTED' };
  const openLocationModal = locContext?.openLocationModal;

  const [disclosureAccepted, setDisclosureAccepted] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage?.getItem(AI_DISCLOSURE_STORAGE_KEY) === 'true';
  });

  const [conversations, setConversations] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [activeAssessment, setActiveAssessment] = useState(null);

  const [recsState, setRecsState] = useState({
    status: 'NONE_REQUESTED',
    recommendations: [],
    totalCandidates: 0,
    hasMore: false,
  });
  const [loadingRecs, setLoadingRecs] = useState(false);

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorState, setErrorState] = useState(null); // { message, retryText, isUnavailable }
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeConvIdRef = useRef(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);
  const messagesEndRef = useRef(null);
  const prevLocationKeyRef = useRef('');

  activeConvIdRef.current = activeConversationId;

  const handleAcceptDisclosure = (checked) => {
    setDisclosureAccepted(checked);
    try {
      if (checked) {
        window.localStorage?.setItem(AI_DISCLOSURE_STORAGE_KEY, 'true');
      } else {
        window.localStorage?.removeItem(AI_DISCLOSURE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const scrollToBottom = useCallback(() => {
    if (messagesEndRef.current && typeof messagesEndRef.current.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending, recsState.recommendations.length, scrollToBottom]);

  const loadConversationList = useCallback(async () => {
    if (!accessToken) return;
    try {
      setLoadingList(true);
      const list = await listConversations({ accessToken, refreshAccessToken });
      setConversations(list);
    } catch {
      // Non-fatal: sidebar shows empty state
    } finally {
      setLoadingList(false);
    }
  }, [accessToken, refreshAccessToken]);

  useEffect(() => {
    loadConversationList();
  }, [loadConversationList]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const cancelInFlight = () => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleNewChat = () => {
    cancelInFlight();
    setActiveConversationId(null);
    activeConvIdRef.current = null;
    setMessages([]);
    setActiveAssessment(null);
    setRecsState({
      status: 'NONE_REQUESTED',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
    });
    setSending(false);
    setLoadingRecs(false);
    setErrorState(null);
  };

  const handleSelectConversation = async (convId) => {
    if (String(convId) === String(activeConvIdRef.current)) return;
    cancelInFlight();
    const seq = requestSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveConversationId(convId);
    activeConvIdRef.current = convId;
    setMessages([]);
    setActiveAssessment(null);
    setRecsState({ status: 'NONE_REQUESTED', recommendations: [], totalCandidates: 0, hasMore: false });
    setSending(false);
    setErrorState(null);

    try {
      const data = await getConversation(convId, auth, { signal: controller.signal });
      if (seq !== requestSeqRef.current || String(activeConvIdRef.current) !== String(convId)) {
        return;
      }
      const loadedMsgs = data.messages || [];
      setMessages(loadedMsgs);
      const lastAssistant = [...loadedMsgs].reverse().find((m) => m.role === 'assistant' && m.assessment);
      if (lastAssistant?.assessment) {
        setActiveAssessment(lastAssistant.assessment);
        if (
          lastAssistant.assessment.recommendDoctor &&
          !lastAssistant.assessment.emergencyWarningDetected &&
          lastAssistant.assessment.urgency !== 'URGENT_CARE'
        ) {
          setLoadingRecs(true);
          try {
            const recRes = await refreshRecommendations(
              convId,
              { location, offset: 0, limit: 3 },
              auth,
              { signal: controller.signal }
            );
            if (seq === requestSeqRef.current && String(activeConvIdRef.current) === String(convId)) {
              setRecsState(recRes);
            }
          } catch {
            // Non-fatal
          } finally {
            if (seq === requestSeqRef.current) setLoadingRecs(false);
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq === requestSeqRef.current) {
        setErrorState({
          message: err.message || 'Could not load conversation.',
          retryText: null,
          isUnavailable: false,
        });
      }
    }
  };

  const handleDeleteConversation = async (convId) => {
    try {
      await deleteConversation(convId, auth);
      setConversations((prev) => prev.filter((c) => String(c._id) !== String(convId)));
      if (String(activeConvIdRef.current) === String(convId)) {
        handleNewChat();
      }
    } catch {
      // Ignore delete error
    }
  };

  const submitMessageText = async (rawText) => {
    const text = String(rawText || '').trim();
    if (!text || sending || !disclosureAccepted) return;

    cancelInFlight();
    const seq = requestSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setSending(true);
    setErrorState(null);

    let targetConvId = activeConvIdRef.current;
    const optimisticUserMsg = {
      _id: `temp-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setInputText('');

    try {
      if (!targetConvId) {
        const created = await createConversation(null, auth, { signal: controller.signal });
        if (seq !== requestSeqRef.current) return;
        targetConvId = created._id;
        setActiveConversationId(targetConvId);
        activeConvIdRef.current = targetConvId;
        setConversations((prev) => [created, ...prev]);
      }

      const result = await sendMessage(
        targetConvId,
        { content: text, location },
        auth,
        { signal: controller.signal }
      );

      if (seq !== requestSeqRef.current || String(activeConvIdRef.current) !== String(targetConvId)) {
        return;
      }

      setMessages((prev) => [
        ...prev.filter((m) => m._id !== optimisticUserMsg._id),
        result.userMessage,
        result.assistantMessage,
      ]);

      setActiveAssessment(result.assessment || null);
      if (result.recommendations) {
        setRecsState(result.recommendations);
      }

      if (result.conversation) {
        setConversations((prev) => {
          const exists = prev.some((c) => String(c._id) === String(result.conversation._id));
          if (!exists) return [result.conversation, ...prev];
          return prev.map((c) =>
            String(c._id) === String(result.conversation._id) ? result.conversation : c
          );
        });
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq !== requestSeqRef.current) return;

      setMessages((prev) => prev.filter((m) => m._id !== optimisticUserMsg._id));
      const isUnavailable = err?.status === 503 || err?.code === 'AI_UNAVAILABLE' || err instanceof TypeError;
      setErrorState({
        message: isUnavailable
          ? 'The AI assistant is temporarily unavailable. You can still browse hospitals and book an appointment directly.'
          : err.message || 'Failed to send message.',
        retryText: text,
        isUnavailable,
      });
    } finally {
      if (seq === requestSeqRef.current) {
        setSending(false);
      }
    }
  };

  // Refresh recommendations when location changes (zero LLM calls)
  const locationKey = JSON.stringify({
    mode: location?.mode,
    cityId: location?.cityId,
    stateCode: location?.stateCode,
    lat: location?.latitude,
    lng: location?.longitude,
  });

  useEffect(() => {
    if (!prevLocationKeyRef.current) {
      prevLocationKeyRef.current = locationKey;
      return;
    }
    if (prevLocationKeyRef.current === locationKey) return;
    prevLocationKeyRef.current = locationKey;

    const convId = activeConvIdRef.current;
    if (
      !convId ||
      !activeAssessment?.recommendDoctor ||
      activeAssessment?.emergencyWarningDetected ||
      activeAssessment?.urgency === 'URGENT_CARE'
    ) {
      return;
    }

    const seq = requestSeqRef.current;
    const controller = new AbortController();
    setLoadingRecs(true);

    refreshRecommendations(convId, { location, offset: 0, limit: 3 }, auth, {
      signal: controller.signal,
    })
      .then((res) => {
        if (seq === requestSeqRef.current && String(activeConvIdRef.current) === String(convId)) {
          setRecsState(res);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (seq === requestSeqRef.current) {
          setLoadingRecs(false);
        }
      });

    return () => controller.abort();
  }, [locationKey]);

  const handleViewMoreDoctors = async () => {
    const convId = activeConvIdRef.current;
    if (!convId || loadingRecs) return;
    setLoadingRecs(true);
    try {
      const nextOffset = recsState.recommendations.length;
      const res = await refreshRecommendations(
        convId,
        { location, offset: nextOffset, limit: 3 },
        auth
      );
      setRecsState((prev) => ({
        ...res,
        recommendations: [...prev.recommendations, ...(res.recommendations || [])],
      }));
    } catch {
      // Non-fatal
    } finally {
      setLoadingRecs(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessageText(inputText);
    }
  };

  const isEmergency = Boolean(activeAssessment?.emergencyWarningDetected);
  const showRecommendationsBlock =
    !isEmergency &&
    activeAssessment?.recommendDoctor &&
    activeAssessment?.urgency !== 'URGENT_CARE';

  return (
    <div className="app-layout">
      <Navbar />

      <div className="ai-shell">
        <AiChatSidebar
          conversations={conversations}
          activeConversationId={activeConversationId}
          loading={loadingList}
          isOpen={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onNewChat={handleNewChat}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteConversation}
        />

        <main className="ai-main-card">
          <header className="ai-chat-header">
            <div className="ai-chat-header-left">
              <button
                type="button"
                className="ai-mobile-menu-btn"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open conversation history"
              >
                <Menu size={20} />
              </button>
              <div className="ai-header-avatar">
                <Bot size={20} aria-hidden="true" />
              </div>
              <div>
                <h1 className="ai-header-title">MediLink AI Health Assistant</h1>
                <p className="ai-header-subtitle">
                  Care navigation &amp; specialist matching • {getLocationDisplayLabel(location)}
                </p>
              </div>
            </div>
          </header>

          <div className="ai-disclaimer-banner" role="note">
            <Info size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{AI_DISCLAIMER_TEXT}</span>
          </div>

          <div className="ai-messages-area">
            {messages.length === 0 ? (
              <AiWelcomeScreen
                disclosureAccepted={disclosureAccepted}
                onAcceptDisclosure={handleAcceptDisclosure}
                onSelectStarter={(prompt) => submitMessageText(prompt)}
              />
            ) : (
              messages.map((msg) => (
                <div
                  key={msg._id}
                  className={`ai-msg-row ${
                    msg.role === 'user' ? 'ai-msg-row-user' : 'ai-msg-row-assistant'
                  }`}
                >
                  <div
                    className={`ai-msg-bubble ${
                      msg.role === 'user' ? 'ai-msg-bubble-user' : 'ai-msg-bubble-assistant'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <span>{msg.content}</span>
                    ) : (
                      <SanitizedMarkdown content={msg.content} />
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="ai-typing-indicator" aria-live="polite">
                <span>MediLink AI is reviewing your message...</span>
              </div>
            )}

            {isEmergency && (
              <EmergencyAlert
                warningSigns={activeAssessment?.warningSigns}
                nextSteps={activeAssessment?.nextSteps}
              />
            )}

            {showRecommendationsBlock && (
              <section className="ai-recs-section" aria-label="Doctor recommendations">
                <div className="ai-recs-header">
                  <div>
                    <h3 className="ai-recs-title">Doctors matching your needs</h3>
                    <p className="ai-recs-subtitle">
                      {(activeAssessment.recommendedSpecializations || []).join(', ')} •{' '}
                      {getLocationDisplayLabel(location)}
                    </p>
                  </div>
                  {openLocationModal && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={openLocationModal}
                    >
                      <MapPin size={14} aria-hidden="true" />
                      <span>Change Location</span>
                    </button>
                  )}
                </div>

                {loadingRecs && (
                  <div className="ai-typing-indicator" style={{ marginBottom: '0.75rem' }}>
                    <span>Finding doctors that match your needs...</span>
                  </div>
                )}

                {recsState.status === 'LOCATION_NEEDED' ? (
                  <div className="ai-recs-empty">
                    <span>Select your city, state, or GPS location to see matching doctors nearby.</span>
                    {openLocationModal && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={openLocationModal}
                      >
                        Select Location
                      </button>
                    )}
                  </div>
                ) : recsState.status === 'UNAVAILABLE' ? (
                  <div className="ai-recs-empty">
                    <span>Doctor recommendations are temporarily unavailable.</span>
                    <Link to="/patient" className="btn btn-secondary btn-sm">
                      Browse Hospitals
                    </Link>
                  </div>
                ) : recsState.recommendations.length === 0 && !loadingRecs ? (
                  <div className="ai-recs-empty">
                    <span>No matching specialists found in your selected location.</span>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {openLocationModal && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={openLocationModal}
                        >
                          Change Location
                        </button>
                      )}
                      <Link to="/patient" className="btn btn-primary btn-sm">
                        Browse Hospitals
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="ai-recs-grid">
                      {recsState.recommendations.map((doc) => (
                        <DoctorRecommendationCard
                          key={`${doc.hospitalId}-${doc.doctorId}`}
                          doctor={doc}
                        />
                      ))}
                    </div>
                    {recsState.hasMore && (
                      <div style={{ marginTop: '0.85rem', textAlign: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={handleViewMoreDoctors}
                          disabled={loadingRecs}
                        >
                          View More Doctors
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {errorState && (
              <div className="ai-error-box" role="alert">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <AlertCircle size={18} aria-hidden="true" />
                  <span>{errorState.message}</span>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {errorState.isUnavailable && (
                    <Link to="/patient" className="btn btn-secondary btn-sm">
                      Browse Hospitals
                    </Link>
                  )}
                  {errorState.retryText && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => submitMessageText(errorState.retryText)}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form
            className="ai-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              submitMessageText(inputText);
            }}
          >
            <textarea
              className="ai-textarea"
              placeholder={
                disclosureAccepted
                  ? 'Describe your symptoms (fictional for demo)...'
                  : 'Accept the AI notice above to chat...'
              }
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!disclosureAccepted || sending}
              rows={1}
              maxLength={2000}
              aria-label="Message MediLink AI"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!disclosureAccepted || sending || !inputText.trim()}
              aria-label="Send message"
            >
              <Send size={16} aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}
