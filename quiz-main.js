// Simple dev logger - always enabled for debugging
const isDev = true;
const log = console.log.bind(console);

let allQuestions = [];
let questions = [];
let questionSequence = [];
let answers = {};
let currentQuestionIndex = 0;
let validatedQuestions = new Set();
let postponedQuestionIds = new Set();
let timeLimit = 7200; // 120 minutes
let timeRemaining = timeLimit;
let timerInterval = null;
let isQuizActive = false;
let refreshProtectionEnabled = false;
let aiValidationResults = {}; // Store AI validation results per question
let userGeminiKey = null; // Optional user-provided Gemini API key

// Maritime & signal weapon question IDs (boats, yachts, distress signals, signal pistols, pyrotechnics)
const MARITIME_QUESTION_IDS = [164, 234, 486, 487, 488, 489, 490, 491, 493, 494, 496, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 509, 510, 511, 512, 513, 514, 515, 516, 517, 518, 519, 520, 521, 522, 523, 524, 525, 527, 528, 529, 530, 531, 533, 534, 535, 536, 537, 538, 539, 540, 541, 543, 544, 545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556, 557, 558, 559, 560, 562, 563, 564, 566, 567, 568, 569, 570, 571, 572, 573];

// Helper function to parse underline syntax and convert newlines to <br>
function parseUnderlines(text) {
  return text
    .replace(/__(.*?)__/g, '<u>$1</u>')
    .replace(/\n( +)/g, (match, spaces) => '<br>' + '&nbsp;'.repeat(spaces.length))
    .replace(/\n/g, '<br>');
}

// Format explanation text with proper paragraphs and spacing
function formatExplanation(text) {
  if (!text) return '';

  // Split by common paragraph markers
  let paragraphs = text.split(/\n\n+/);

  // If no double newlines, try splitting by period followed by capital letter (new sentence)
  if (paragraphs.length === 1) {
    // Split on patterns like ". Capital letter" or "? Capital letter" or "! Capital letter"
    paragraphs = text.split(/([.!?])\s+(?=[A-ZÄÖÜ])/);

    // Rejoin the punctuation with the preceding text
    const formatted = [];
    for (let i = 0; i < paragraphs.length; i += 2) {
      if (i + 1 < paragraphs.length) {
        formatted.push(paragraphs[i] + paragraphs[i + 1]);
      } else {
        formatted.push(paragraphs[i]);
      }
    }
    paragraphs = formatted;
  }

  // Wrap each paragraph in <p> tags
  return paragraphs
    .map(p => p.trim())
    .filter(p => p.length > 0)
    .map(p => `<p>${p}</p>`)
    .join('');
}

// Validate single-input answer with backend (includes AI validation)
async function validateWithBackend(questionId, userAnswer) {
  console.log('[VALIDATE] Q' + questionId, 'userAnswer:', userAnswer);
  const response = await fetch('/api/validate-answer', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ questionId, userAnswer })
  });

  if (!response.ok) {
    throw new Error(`Backend returned ${response.status}: ${response.statusText}`);
  }

  const result = await response.json();
  console.log('[VALIDATE] Q' + questionId, 'result:', result);

  if (result.error) {
    throw new Error(result.error);
  }

  return result;
}

// Validate multi-input answer with backend (includes AI validation for all fields)
async function validateMultiInputWithBackend(questionId, userAnswers) {
  console.log('[VALIDATE-MULTI] Q' + questionId, 'userAnswers:', userAnswers);
  const response = await fetch('/api/validate-multi-input', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ questionId, userAnswers })
  });

  if (!response.ok) {
    throw new Error(`Backend returned ${response.status}: ${response.statusText}`);
  }

  const result = await response.json();
  console.log('[VALIDATE-MULTI] Q' + questionId, 'result:', result);

  if (result.error) {
    throw new Error(result.error);
  }

  return result;
}

// Helper function to strip formatting for flexible comparison
function stripFormatting(text) {
  if (!text || typeof text !== 'string') return '';
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

// Helper function to normalize distance (e.g., "300m", "300 m", "300" -> "300m")

// Client-side Gemini validation (optional)
async function validateWithGemini(questionText, correctAnswer, userAnswer, apiKey) {
  if (!apiKey) return false;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const prompt = `Prüfer für Sachkundeprüfung Waffenrecht.

Frage: "${questionText}"
Richtige Antwort: "${correctAnswer}"
Antwort des Prüflings: "${userAnswer}"

Antworte NUR mit "RICHTIG" oder "FALSCH":
- RICHTIG = alle wichtigen rechtlichen Konzepte/Elemente vorhanden (Bedeutung stimmt)
- FALSCH = wichtige rechtliche Konzepte fehlen oder falsche Bedeutung

WICHTIG - Prüfe NUR den Inhalt, NICHT die Grammatik:
- Grammatikfehler IGNORIEREN
- Rechtschreibfehler IGNORIEREN
- Synonyme AKZEPTIEREN
- Abkürzungen OK wenn korrekt
- Information aus der FRAGE muss NICHT wiederholt werden

Antwort:`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    if (!res.ok) {
      console.error('[GEMINI] API error', res.status);
      return false;
    }

    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim().toUpperCase();
    console.log('[GEMINI] Response:', text);
    return text.includes('RICHTIG');
  } catch (err) {
    console.error('[GEMINI] Call failed:', err);
    return false;
  }
}

// Local fuzzy + special-case validation (mirrors previous backend logic, simplified)
function localValidateTextAnswer(q, userAnswers) {
  // Reuse the same logic that was previously only for display after validation
  // This is a simplified but functional version of the checks in renderQuestion
  const normalizeText = (text) => (!text || typeof text !== 'string') ? '' : text.toLowerCase().trim().replace(/\s+/g, ' ');
  
  if (q.numInputs === 1) {
    const userAns = (userAnswers[0] || '').trim();
    if (!userAns) return { valid: false, usedAI: false };
    
    const normalizedUser = normalizeText(userAns);
    
    // Special cases
    if (q.id === 163 || q.id === 560) {
      const hasSchuss = normalizedUser.includes('nicht schuss') || normalizedUser.includes('nicht schussbereit');
      const hasZugriff = normalizedUser.includes('nicht zugriff') || normalizedUser.includes('nicht zugriffsbereit');
      return { valid: hasSchuss && hasZugriff, usedAI: false };
    }
    if (q.id === 184) {
      return { valid: normalizedUser.includes('ja') && normalizedUser.includes('waffenschein') && normalizedUser.includes('nicht'), usedAI: false };
    }
    if (q.id === 533) {
      const stripped = stripFormatting(userAns);
      const hasPT1 = stripped.includes('bam pt1') || stripped.includes('bam pt i');
      const hasPT2 = stripped.includes('bam pt2') || stripped.includes('bam pt ii');
      return { valid: hasPT1 && hasPT2, usedAI: false };
    }
    
    // General matching against correctAnswers
    if (q.correctAnswers) {
      for (const correct of q.correctAnswers) {
        const normCorrect = normalizeText(correct);
        if (normalizedUser === normCorrect || 
            normalizedUser.includes(normCorrect) || 
            normCorrect.includes(normalizedUser) ||
            fuzzyMatch(userAns, correct)) {
          return { valid: true, usedAI: false };
        }
      }
    }
    return { valid: false, usedAI: false };
  }
  
  // Multi-input: simplified order-agnostic / positional check
  // (full logic is complex; this covers the common cases)
  const filled = userAnswers.filter(a => a && a.trim());
  if (filled.length !== q.numInputs) return { valid: false, usedAI: false, fieldResults: [] };
  
  let allValid = true;
  const fieldResults = [];
  
  if (q.alternativeAnswers && !q.inputLabels) {
    const allOpts = q.alternativeAnswers.flat();
    for (const ua of filled) {
      const ok = allOpts.some(ca => {
        const nu = normalizeText(ua);
        const nc = normalizeText(ca);
        return nu === nc || nu.includes(nc) || nc.includes(nu) || fuzzyMatch(ua, ca);
      });
      fieldResults.push({ valid: ok, usedAI: false });
      if (!ok) allValid = false;
    }
  } else if (q.correctAnswers) {
    for (let i = 0; i < q.numInputs; i++) {
      const ua = userAnswers[i] || '';
      const ca = q.correctAnswers[i] || '';
      const nu = normalizeText(ua);
      const nc = normalizeText(ca);
      const ok = ua.trim() && (nu === nc || nu.includes(nc) || nc.includes(nu) || fuzzyMatch(ua, ca));
      fieldResults.push({ valid: ok, usedAI: false });
      if (!ok) allValid = false;
    }
  }
  
  return { valid: allValid, usedAI: false, fieldResults };
}

function normalizeDistance(text) {
  if (!text || typeof text !== 'string') return '';
  const cleaned = text.toLowerCase().trim().replace(/\s+/g, '');
  const match = cleaned.match(/^(\d+)(m)?$/);
  return match ? match[1] + 'm' : cleaned;
}

// Levenshtein distance for fuzzy matching
function levenshteinDistance(str1, str2) {
  const len1 = str1.length;
  const len2 = str2.length;
  const matrix = Array(len1 + 1).fill(null).map(() => Array(len2 + 1).fill(0));

  for (let i = 0; i <= len1; i++) matrix[i][0] = i;
  for (let j = 0; j <= len2; j++) matrix[0][j] = j;

  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[len1][len2];
}

// Calculate similarity score (0-1)
function similarity(str1, str2) {
  const longer = str1.length > str2.length ? str1 : str2;
  const shorter = str1.length > str2.length ? str2 : str1;

  if (longer.length === 0) return 1.0;

  const distance = levenshteinDistance(longer, shorter);
  return (longer.length - distance) / longer.length;
}

// Extract all numbers from a string
function extractNumbers(text) {
  const matches = text.match(/\d+/g);
  return matches ? matches : [];
}

// Fuzzy match helper with number validation
function fuzzyMatch(userAns, correctAns, threshold = 0.85) {
  const normalizeText = (text) => (!text || typeof text !== 'string') ? '' : text.toLowerCase().trim().replace(/\s+/g, ' ');
  const normUser = normalizeText(userAns);
  const normCorrect = normalizeText(correctAns);

  // Check if similarity is high enough
  if (similarity(normUser, normCorrect) < threshold) {
    return false;
  }

  // Extract numbers from both strings
  const userNumbers = extractNumbers(userAns);
  const correctNumbers = extractNumbers(correctAns);

  // If both contain numbers, they must match exactly
  if (userNumbers.length > 0 && correctNumbers.length > 0) {
    // Numbers must be in the same positions and have the same values
    if (userNumbers.length !== correctNumbers.length) {
      return false;
    }
    for (let i = 0; i < userNumbers.length; i++) {
      if (userNumbers[i] !== correctNumbers[i]) {
        return false;
      }
    }
  }

  return true;
}

function shuffleArray(array) {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// Shuffle options for multiple choice questions and update correct answer indices
function shuffleQuestionOptions(question) {
  // Only shuffle multiple choice questions, not text-input
  if (question.type === 'text-input' || !question.options || question.options.length === 0) {
    question.shuffleMap = null; // Mark as not shuffled
    return;
  }

  log(`[SHUFFLE] Q${question.id} BEFORE: options=[${question.options.join(', ')}], correct=[${question.correct}]`);

  // Create array of indices with their original positions
  const indexMap = question.options.map((opt, idx) => ({ option: opt, originalIdx: idx }));

  // Shuffle the options
  for (let i = indexMap.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexMap[i], indexMap[j]] = [indexMap[j], indexMap[i]];
  }

  // Update the options array
  question.options = indexMap.map(item => item.option);

  // Store shuffle mapping: shuffledIndex -> originalIndex
  question.shuffleMap = indexMap.map(item => item.originalIdx);

  // Update the correct answer indices to match the new positions
  question.correct = question.correct.map(oldIdx => {
    // Find where the option that was at oldIdx is now located
    return indexMap.findIndex(item => item.originalIdx === oldIdx);
  });

  log(`[SHUFFLE] Q${question.id} AFTER:  options=[${question.options.join(', ')}], correct=[${question.correct}], shuffleMap=[${question.shuffleMap}]`);
}

function setupRefreshProtection() {
  if (refreshProtectionEnabled) return;

  isQuizActive = true;
  refreshProtectionEnabled = true;

  window.addEventListener('beforeunload', function(e) {
    if (isQuizActive) {
      e.preventDefault();
      e.returnValue = 'Sie haben ungespeicherten Fortschritt. Möchten Sie die Seite wirklich verlassen?';
    }
  });
}

function removeRefreshProtection() {
  isQuizActive = false;
  refreshProtectionEnabled = false;
}

async function loadQuestions(mode = 'all', count = null) {
    console.log('[LOAD] loadQuestions() called with mode:', mode, 'count:', count);
    const res = await fetch('./questions.json');
    if (!res.ok) throw new Error('Fragenkatalog konnte nicht geladen werden');
    allQuestions = await res.json();

    // Filter questions based on mode
    let filteredQuestions = allQuestions;

    if (mode === 'maritime') {
        // ONLY maritime questions (signal weapons, pyrotechnics, explosives)
        filteredQuestions = allQuestions.filter(q => MARITIME_QUESTION_IDS.includes(q.id));
        console.log(`[LOAD] Filtered to ${filteredQuestions.length} maritime questions`);
    } else {
        // For 'all' and 'text-only': EXCLUDE maritime questions
        filteredQuestions = allQuestions.filter(q => !MARITIME_QUESTION_IDS.includes(q.id));
        console.log(`[LOAD] Excluded maritime, ${filteredQuestions.length} firearms questions remaining`);

        if (mode === 'text-only') {
            filteredQuestions = filteredQuestions.filter(q => q.type === 'text-input');
            console.log(`[LOAD] Filtered to ${filteredQuestions.length} text-input questions`);
        }
    }

    // Determine how many questions to use
    let questionCount = count;
    if (!questionCount) {
        questionCount = (mode === 'text-only') ? 20 : 100;
    }

    // For "all" mode: mix 2% text-input with 98% multiple-choice
    if (mode === 'all') {
        const textInputPool = filteredQuestions.filter(q => q.type === 'text-input');
        const multipleChoicePool = filteredQuestions.filter(q => q.type !== 'text-input');

        // Calculate 2 text-input per 100 questions (2%)
        const textInputCount = Math.ceil(questionCount * 0.02);
        const multipleChoiceCount = questionCount - textInputCount;

        console.log(`[LOAD] Mixing ${textInputCount} text-input + ${multipleChoiceCount} multiple-choice = ${questionCount} total`);

        // Select random questions from each pool
        const selectedTextInput = shuffleArray(textInputPool).slice(0, textInputCount);
        const selectedMultipleChoice = shuffleArray(multipleChoicePool).slice(0, multipleChoiceCount);

        // Combine and shuffle
        questions = shuffleArray([...selectedTextInput, ...selectedMultipleChoice]);
    } else {
        // For "text-only" mode: all text-input
        questions = shuffleArray(filteredQuestions).slice(0, questionCount);
    }

    questionSequence = [...questions];

    console.log(`[LOAD] About to shuffle ${questions.length} questions`);

    // Shuffle options for each multiple choice question
    let multipleChoiceCount = 0;
    let textInputCount = 0;
    questions.forEach(q => {
      shuffleQuestionOptions(q);

      if (q.type === 'text-input') {
        answers[q.id] = Array(q.numInputs).fill('');
        textInputCount++;
      } else {
        answers[q.id] = [];
        multipleChoiceCount++;
      }
    });

    log(`[SHUFFLE] Summary: ${multipleChoiceCount} multiple choice shuffled, ${textInputCount} text-input skipped`);

    renderQuestion();
    document.getElementById('total').textContent = questions.length;
    startTimer();
    setupRefreshProtection();
}

function startTimer() {
    timerInterval = setInterval(() => {
        timeRemaining--;
        updateTimerDisplay();

        if (timeRemaining <= 0) {
            clearInterval(timerInterval);
            autoSubmitQuiz();
        }
    }, 1000);
}

function updateTimerDisplay() {
    const minutes = Math.floor(timeRemaining / 60);
    const seconds = timeRemaining % 60;
    const display = `Zeit: ${minutes}:${seconds.toString().padStart(2, '0')}`;
    document.getElementById('timer').textContent = display;

    const timerElement = document.getElementById('timer');
    if (timeRemaining <= 300) {
        timerElement.style.color = 'red';
        timerElement.style.fontWeight = 'bold';
    }
}

function autoSubmitQuiz() {
    removeRefreshProtection();
    if (!validatedQuestions.has(questionSequence[currentQuestionIndex].id)) {
        validatedQuestions.add(questionSequence[currentQuestionIndex].id);
    }
    submitQuiz();
}

function renderQuestion() {
    const q = questionSequence[currentQuestionIndex];
    console.log('[RENDER] Q' + q.id, 'index:', currentQuestionIndex, 'type:', q.type, 'validated:', validatedQuestions.has(q.id));
    const quizDiv = document.getElementById('quiz');
    const isValidated = validatedQuestions.has(q.id);

    let isCorrect = false;
    let questionHTML = '';

    if (q.type === 'text-input') {
        // Text input question rendering
        if (isValidated) {
            const normalizeText = (text) => (!text || typeof text !== 'string') ? '' : text.toLowerCase().trim().replace(/\s+/g, ' ');
            const userAnswers = answers[q.id].filter(a => a.trim().length > 0);
            const correctAnswers = q.correctAnswers ? q.correctAnswers.map(a => normalizeText(a)) : [];
            const normalizedUser = userAnswers.map(a => normalizeText(a));

            // Special handling for Q418 - distance validation
            if (q.id === 418) {
                const normalizedDistancesCorrect = q.correctAnswers.map(a => normalizeDistance(a || ''));
                const normalizedDistancesUser = answers[q.id].map(a => normalizeDistance(a || ''));
                isCorrect = normalizedDistancesCorrect.every((correctAns, idx) =>
                    normalizedDistancesUser[idx] === correctAns
                ) && normalizedDistancesUser.filter(a => a.length > 0).length === normalizedDistancesCorrect.length;
            }
            // Special handling for Q163 and Q560 - flexible keyword validation
            else if ((q.id === 163 || q.id === 560) && normalizedUser.length === 1) {
                const hasSchussbereit = normalizedUser[0].includes('nicht schussbereit') || normalizedUser[0].includes('nicht schuss');
                const hasZugriffsbereit = normalizedUser[0].includes('nicht zugriffsbereit') || normalizedUser[0].includes('nicht zugriff');
                isCorrect = hasSchussbereit && hasZugriffsbereit;
            }
            // Special handling for Q184 - flexible keyword validation (Ja + Waffenschein + nicht)
            else if (q.id === 184 && normalizedUser.length === 1) {
                const hasJa = normalizedUser[0].includes('ja');
                const hasWaffenschein = normalizedUser[0].includes('waffenschein');
                const hasNicht = normalizedUser[0].includes('nicht');
                isCorrect = hasJa && hasWaffenschein && hasNicht;
            }
            // Special handling for Q533 - flexible BAM-PT1/PT2 validation
            else if (q.id === 533 && normalizedUser.length === 1) {
                const stripped = stripFormatting(normalizedUser[0]);
                const hasPT1 = stripped.includes('bam pt1') || stripped.includes('bam pt i');
                const hasPT2 = stripped.includes('bam pt2') || stripped.includes('bam pt ii');
                isCorrect = hasPT1 && hasPT2;
            }
            // If numInputs is 1 and there are multiple acceptable variations
            else if (q.numInputs === 1 && q.correctAnswers && q.correctAnswers.length > 1) {
                // Check if user's single answer matches ANY of the correct variations
                isCorrect = normalizedUser.length === 1 &&
                            correctAnswers.some(correctAns =>
                                normalizedUser[0] === correctAns ||
                                normalizedUser[0].includes(correctAns) ||
                                correctAns.includes(normalizedUser[0])
                            );
            } else {
                // Check if question has alternativeAnswers
                if (q.alternativeAnswers) {
                    // For questions with labeled inputs, order matters
                    if (q.inputLabels) {
                        isCorrect = q.alternativeAnswers.every((alternatives, idx) => {
                            const userAns = answers[q.id][idx] || '';
                            if (userAns.trim().length === 0) return false;
                            return alternatives.some(alt => {
                                const normalizedUser = normalizeText(userAns);
                                const normalizedAlt = normalizeText(alt);
                                return normalizedUser === normalizedAlt ||
                                       normalizedUser.includes(normalizedAlt) ||
                                       normalizedAlt.includes(normalizedUser) ||
                                       fuzzyMatch(userAns, alt);
                            });
                        });
                    } else {
                        // For unlabeled questions, order doesn't matter
                        const allCorrectOptions = q.alternativeAnswers.flat();
                        const filledUserAnswers = answers[q.id].filter(a => a && a.trim().length > 0);
                        isCorrect = filledUserAnswers.length === q.numInputs &&
                                  filledUserAnswers.every(userAns =>
                                      allCorrectOptions.some(correctAns => {
                                          const normUser = normalizeText(userAns);
                                          const normCorrect = normalizeText(correctAns);
                                          return normUser === normCorrect ||
                                                 normUser.includes(normCorrect) ||
                                                 normCorrect.includes(normUser) ||
                                                 fuzzyMatch(userAns, correctAns);
                                      })
                                  );
                    }
                } else {
                    // For unlabeled multiple inputs, order doesn't matter
                    if (!q.inputLabels && q.numInputs > 1) {
                        const filledUserAnswers = answers[q.id].filter(a => a && a.trim().length > 0);
                        isCorrect = filledUserAnswers.length === correctAnswers.length &&
                                  correctAnswers.every(correctAns =>
                                      filledUserAnswers.some(userAns => {
                                          const normUser = normalizeText(userAns);
                                          const normCorrect = normalizeText(correctAns);
                                          return normUser === normCorrect ||
                                                 normUser.includes(normCorrect) ||
                                                 normCorrect.includes(normUser) ||
                                                 fuzzyMatch(userAns, correctAns);
                                      })
                                  );
                    } else {
                        // For labeled inputs, order matters
                        isCorrect = correctAnswers.every((correctAns, idx) => {
                            const userAns = answers[q.id][idx] || '';
                            if (userAns.trim().length === 0) return false;
                            const normUser = normalizeText(userAns);
                            const normCorrect = normalizeText(correctAns);
                            return normUser.includes(normCorrect) ||
                                   normCorrect.includes(normUser) ||
                                   fuzzyMatch(userAns, correctAns);
                        }) && answers[q.id].filter(a => a && a.trim().length > 0).length === correctAnswers.length;
                    }
                }
            }

            // Override with AI validation result if available
            if (!isCorrect && aiValidationResults[q.id]) {
                if (q.numInputs === 1 && aiValidationResults[q.id].valid) {
                    // Single-input: check .valid
                    isCorrect = true;
                } else if (q.numInputs > 1 && aiValidationResults[q.id].fieldResults) {
                    // Multi-input: check if all fields are valid
                    const filledCount = answers[q.id].filter(a => a && a.trim().length > 0).length;
                    const expectedCount = q.correctAnswers ? q.correctAnswers.length : q.numInputs;
                    const allFieldsValid = aiValidationResults[q.id].fieldResults.every(f => f.valid) &&
                                          filledCount === expectedCount;
                    if (allFieldsValid) {
                        isCorrect = true;
                    }
                }
            }
        }

        questionHTML = `
            <div class="question">
                <h3>Q${q.id}: ${parseUnderlines(q.question)}</h3>
                ${isValidated ? `<div class="feedback-banner ${isCorrect ? 'correct' : 'incorrect'}">
                    ${isCorrect ? '✓ Correct!' : '✗ Incorrect!'}
                </div>` : ''}
                ${(() => {
                    // Track which hints have been shown to avoid duplicates
                    const shownHints = new Set();
                    return Array.from({length: q.numInputs}, (_, i) => {
                    const userValue = answers[q.id][i] || '';
                    let inputClass = 'text-input-field';
                    let showCorrect = '';

                    if (isValidated) {
                        const normalizeText = (text) => (!text || typeof text !== 'string') ? '' : text.toLowerCase().trim().replace(/\s+/g, ' ');
                        const normalizedUser = normalizeText(userValue);
                        let isThisCorrect = false;

                        // Special handling for Q418 - distance validation
                        if (q.id === 418) {
                            const normalizedDistanceUser = normalizeDistance(userValue || '');
                            const normalizedDistanceCorrect = normalizeDistance(q.correctAnswers[i] || '');
                            isThisCorrect = normalizedDistanceUser === normalizedDistanceCorrect;
                        }
                        // Special handling for Q163 and Q560 - flexible keyword validation
                        else if ((q.id === 163 || q.id === 560) && q.numInputs === 1) {
                            const hasSchussbereit = normalizedUser.includes('nicht schussbereit') || normalizedUser.includes('nicht schuss');
                            const hasZugriffsbereit = normalizedUser.includes('nicht zugriffsbereit') || normalizedUser.includes('nicht zugriff');
                            isThisCorrect = hasSchussbereit && hasZugriffsbereit;
                        }
                        // Special handling for Q184 - flexible keyword validation
                        else if (q.id === 184 && q.numInputs === 1) {
                            const hasJa = normalizedUser.includes('ja');
                            const hasWaffenschein = normalizedUser.includes('waffenschein');
                            const hasNicht = normalizedUser.includes('nicht');
                            isThisCorrect = hasJa && hasWaffenschein && hasNicht;
                        }
                        // Special handling for Q533 - flexible BAM-PT1/PT2 validation
                        else if (q.id === 533 && q.numInputs === 1) {
                            const stripped = stripFormatting(userValue);
                            const hasPT1 = stripped.includes('bam pt1') || stripped.includes('bam pt i');
                            const hasPT2 = stripped.includes('bam pt2') || stripped.includes('bam pt ii');
                            isThisCorrect = hasPT1 && hasPT2;
                        }
                        // If there are multiple correct answers for a single input, check if user matches ANY
                        else if (q.numInputs === 1 && q.correctAnswers && q.correctAnswers.length > 1) {
                            isThisCorrect = q.correctAnswers.some(correctAns => {
                                const normalizedCorrect = normalizeText(correctAns);
                                return normalizedUser === normalizedCorrect ||
                                       normalizedUser.includes(normalizedCorrect) ||
                                       normalizedCorrect.includes(normalizedUser);
                            });
                        } else {
                            // Check if question has alternativeAnswers for this field
                            if (q.alternativeAnswers) {
                                // For labeled inputs, check specific field
                                if (q.inputLabels) {
                                    isThisCorrect = q.alternativeAnswers[i].some(alt => {
                                        const normalizedAlt = normalizeText(alt);
                                        return normalizedUser === normalizedAlt ||
                                               normalizedUser.includes(normalizedAlt) ||
                                               normalizedAlt.includes(normalizedUser) ||
                                               fuzzyMatch(userValue, alt);
                                    });
                                } else {
                                    // For unlabeled, check if answer matches ANY correct option
                                    const allCorrectOptions = q.alternativeAnswers.flat();
                                    isThisCorrect = allCorrectOptions.some(alt => {
                                        const normalizedAlt = normalizeText(alt);
                                        return normalizedUser === normalizedAlt ||
                                               normalizedUser.includes(normalizedAlt) ||
                                               normalizedAlt.includes(normalizedUser) ||
                                               fuzzyMatch(userValue, alt);
                                    });
                                }
                            } else if (q.correctAnswers) {
                                // For unlabeled multiple inputs, check if answer matches ANY correct answer
                                if (!q.inputLabels && q.numInputs > 1) {
                                    isThisCorrect = q.correctAnswers.some(correctAns => {
                                        const normalizedCorrect = normalizeText(correctAns);
                                        return normalizedUser === normalizedCorrect ||
                                               normalizedUser.includes(normalizedCorrect) ||
                                               normalizedCorrect.includes(normalizedUser) ||
                                               fuzzyMatch(userValue, correctAns);
                                    });
                                } else {
                                    // For labeled inputs, check specific field
                                    const normalizedCorrect = normalizeText(q.correctAnswers[i] || '');
                                    isThisCorrect = normalizedUser.includes(normalizedCorrect) ||
                                                   normalizedCorrect.includes(normalizedUser) ||
                                                   fuzzyMatch(userValue, q.correctAnswers[i] || '');
                                }
                            }
                        }

                        // Override with AI validation result if available
                        if (aiValidationResults[q.id]) {
                            if (q.numInputs === 1 && aiValidationResults[q.id].valid &&
                                normalizeText(userValue) === normalizeText(answers[q.id][0])) {
                                // Single-input: check .valid
                                isThisCorrect = true;
                            } else if (q.numInputs > 1 && aiValidationResults[q.id].fieldResults &&
                                       aiValidationResults[q.id].fieldResults[i]) {
                                // Multi-input: check specific field result
                                if (aiValidationResults[q.id].fieldResults[i].valid) {
                                    isThisCorrect = true;
                                }
                            }
                        }

                        // Check if this was a fuzzy match (typo)
                        let wasFuzzyMatch = false;
                        let correctSpelling = '';

                        if (isThisCorrect && userValue.trim().length > 0) {
                            // Determine if it was exact or fuzzy
                            let isExactMatch = false;

                            if (q.alternativeAnswers) {
                                const alternatives = q.inputLabels ? q.alternativeAnswers[i] : q.alternativeAnswers.flat();
                                isExactMatch = alternatives.some(alt => {
                                    const normUser = normalizeText(userValue);
                                    const normAlt = normalizeText(alt);
                                    const normalizedMatch = normUser === normAlt || normUser.includes(normAlt) || normAlt.includes(normUser);
                                    const exactWithCase = userValue.trim() === alt.trim();
                                    return normalizedMatch && exactWithCase;
                                });
                                if (!isExactMatch) {
                                    // Find the correct spelling (including capitalization)
                                    correctSpelling = alternatives.find(alt => {
                                        const normUser = normalizeText(userValue);
                                        const normAlt = normalizeText(alt);
                                        return normUser === normAlt || normUser.includes(normAlt) || normAlt.includes(normUser) || fuzzyMatch(userValue, alt);
                                    });
                                }
                                // For unlabeled multi-input: track which answer was matched to avoid showing it as hint for other fields
                                if (!q.inputLabels && q.numInputs > 1) {
                                    if (correctSpelling) {
                                        shownHints.add(normalizeText(correctSpelling));
                                    } else if (isExactMatch) {
                                        // For exact matches, find and track the matched alternative
                                        const matchedAlt = alternatives.find(alt => {
                                            const normUser = normalizeText(userValue);
                                            const normAlt = normalizeText(alt);
                                            return (normUser === normAlt || normUser.includes(normAlt) || normAlt.includes(normUser)) &&
                                                   userValue.trim() === alt.trim();
                                        });
                                        if (matchedAlt) shownHints.add(normalizeText(matchedAlt));
                                    }
                                }
                            } else if (q.correctAnswers) {
                                let correctAns;
                                if (q.inputLabels) {
                                    // Labeled: use positional answer
                                    correctAns = q.correctAnswers[i];
                                } else {
                                    // Unlabeled: find best match using score-based approach
                                    const normUser = normalizeText(userValue);

                                    // Get all user answers (excluding current field) to avoid suggesting already-used answers
                                    const otherUserAnswers = answers[q.id]
                                        .map((ans, idx) => idx !== i ? normalizeText(ans || '') : '')
                                        .filter(ans => ans.length > 0);

                                    let bestMatch = null;
                                    let bestScore = -1;

                                    q.correctAnswers.forEach(ans => {
                                        const normAns = normalizeText(ans);

                                        // Skip if user already entered this answer in another field
                                        if (otherUserAnswers.some(userAns =>
                                            userAns === normAns ||
                                            userAns.includes(normAns) ||
                                            normAns.includes(userAns))) {
                                            return;
                                        }

                                        let score = 0;
                                        const sim = similarity(normUser, normAns);

                                        if (normUser === normAns) {
                                            score = 10000; // Exact match
                                        } else if (sim >= 0.85) {
                                            score = 3000 + Math.floor(sim * 1000); // High similarity (85%+)
                                        } else if (sim >= 0.5) {
                                            // Moderate similarity: score based on similarity percentage
                                            score = Math.floor(sim * 2000); // 50-85% similarity
                                        }

                                        if (score > bestScore) {
                                            bestScore = score;
                                            bestMatch = ans;
                                        }
                                    });

                                    correctAns = bestMatch;
                                }

                                const normUser = normalizeText(userValue);
                                const normCorrect = normalizeText(correctAns || '');

                                // Check normalized match (including fuzzy match for accented characters)
                                const normalizedMatch = normUser === normCorrect ||
                                                       normUser.includes(normCorrect) ||
                                                       normCorrect.includes(normUser) ||
                                                       fuzzyMatch(userValue, correctAns || '');

                                // Also check exact match including capitalization
                                const exactWithCase = userValue.trim() === (correctAns || '').trim();

                                // Only exact if both normalized AND original match
                                isExactMatch = normalizedMatch && exactWithCase;

                                if (!isExactMatch && correctAns) {
                                    correctSpelling = correctAns;
                                }

                                // For unlabeled multi-input: track which answer was matched to avoid showing it as hint for other fields
                                if (!q.inputLabels && q.numInputs > 1 && correctAns) {
                                    shownHints.add(normalizeText(correctAns));
                                }
                            }

                            // Check if AI validated this answer
                            const wasAIValidated = (q.numInputs === 1 && aiValidationResults[q.id] && aiValidationResults[q.id].usedAI) ||
                                                  (q.numInputs > 1 && aiValidationResults[q.id] && aiValidationResults[q.id].fieldResults &&
                                                   aiValidationResults[q.id].fieldResults[i] && aiValidationResults[q.id].fieldResults[i].usedAI);

                            // For AI-validated answers in unlabeled multi-input: track the best matching answer
                            if (wasAIValidated && !q.inputLabels && q.numInputs > 1 && !correctSpelling && !q.alternativeAnswers) {
                                // AI accepted this answer, but we didn't find an exact/fuzzy match
                                // Find the best matching correct answer to track
                                const normUser = normalizeText(userValue);
                                const otherUserAnswers = answers[q.id]
                                    .map((ans, idx) => idx !== i ? normalizeText(ans || '') : '')
                                    .filter(ans => ans.length > 0);

                                let bestMatch = null;
                                let bestSim = 0;

                                q.correctAnswers.forEach(ans => {
                                    const normAns = normalizeText(ans);
                                    // Skip if already used in another field
                                    if (otherUserAnswers.some(userAns =>
                                        userAns === normAns || userAns.includes(normAns) || normAns.includes(userAns))) {
                                        return;
                                    }
                                    const sim = similarity(normUser, normAns);
                                    if (sim > bestSim) {
                                        bestSim = sim;
                                        bestMatch = ans;
                                    }
                                });

                                if (bestMatch) {
                                    shownHints.add(normalizeText(bestMatch));
                                }
                            }

                            if (wasAIValidated) {
                                inputClass += ' ai-match-input';
                            } else if (isExactMatch) {
                                inputClass += ' correct-input';
                            } else {
                                inputClass += ' fuzzy-match-input';
                                wasFuzzyMatch = true;
                            }
                        } else {
                            // Incorrect or empty - both should be red
                            inputClass += ' incorrect-input';
                        }

                        if (wasFuzzyMatch) {
                            showCorrect = `<div class="fuzzy-match-hint">⚠️ Akzeptiert, aber richtige Schreibweise: <strong>${parseUnderlines(correctSpelling)}</strong></div>`;
                        }
                        if (!isThisCorrect || userValue.trim().length === 0) {
                            // Show hint for incorrect/empty field
                            let hintAnswer;

                            if (q.alternativeAnswers) {
                                // For alternativeAnswers questions: show any unused alternative
                                const allAlternatives = q.alternativeAnswers.flat();
                                const normalizedUserAnswers = answers[q.id].map(a => normalizeText(a || '')).filter(a => a.length > 0);
                                const unusedAlternative = allAlternatives.find(alt => {
                                    const normAlt = normalizeText(alt);
                                    if (shownHints.has(normAlt)) return false;
                                    return !normalizedUserAnswers.some(userAns =>
                                        userAns === normAlt ||
                                        userAns.includes(normAlt) ||
                                        normAlt.includes(userAns)
                                    );
                                });
                                hintAnswer = unusedAlternative;
                                if (hintAnswer) {
                                    shownHints.add(normalizeText(hintAnswer));
                                }
                            } else if (q.numInputs === 1 && q.correctAnswers && q.correctAnswers.length > 1) {
                                // Single input with multiple acceptable answers
                                hintAnswer = q.correctAnswers[0];
                            } else if (!q.inputLabels && q.numInputs > 1 && q.correctAnswers) {
                                // Unlabeled multi-input: for empty fields, show a missing answer
                                if (userValue.trim().length === 0) {
                                    const normalizedUserAnswers = answers[q.id].map(a => normalizeText(a || '')).filter(a => a.length > 0);
                                    const unusedAnswer = q.correctAnswers.find(correctAns => {
                                        const normCorrect = normalizeText(correctAns);
                                        // Skip if already shown as hint
                                        if (shownHints.has(normCorrect)) return false;
                                        // Skip if user already entered this answer
                                        return !normalizedUserAnswers.some(userAns =>
                                            userAns === normCorrect ||
                                            userAns.includes(normCorrect) ||
                                            normCorrect.includes(userAns)
                                        );
                                    });
                                    hintAnswer = unusedAnswer;
                                    // Mark this hint as shown
                                    if (hintAnswer) {
                                        shownHints.add(normalizeText(hintAnswer));
                                    }
                                } else {
                                    // For incorrect non-empty answers: try to find closest match
                                    const normUser = normalizeText(userValue);
                                    const normalizedUserAnswers = answers[q.id].map(a => normalizeText(a || '')).filter(a => a.length > 0);
                                    let bestMatch = null;
                                    let bestScore = 0;

                                    q.correctAnswers.forEach(correctAns => {
                                        const normCorrect = normalizeText(correctAns);

                                        // Skip if already shown as hint or already entered by user
                                        if (shownHints.has(normCorrect)) return;
                                        if (normalizedUserAnswers.some(userAns =>
                                            userAns === normCorrect ||
                                            userAns.includes(normCorrect) ||
                                            normCorrect.includes(userAns)
                                        )) return;

                                        // Calculate score based on keyword overlap
                                        let score = 0;

                                        // Check substring matches (like "bedurfnis" in "ich muss ein bedurfnis nachweisen")
                                        if (normUser.length >= 3 && normCorrect.includes(normUser)) {
                                            score = 500 + normUser.length;
                                        } else if (normCorrect.length >= 3 && normUser.includes(normCorrect)) {
                                            score = 400 + normCorrect.length;
                                        } else {
                                            // Check word overlap
                                            const userWords = normUser.split(/\s+/);
                                            const correctWords = normCorrect.split(/\s+/);
                                            let commonWords = 0;
                                            userWords.forEach(uw => {
                                                if (uw.length >= 3 && correctWords.some(cw => cw.includes(uw) || uw.includes(cw))) {
                                                    commonWords++;
                                                }
                                            });
                                            if (commonWords > 0) {
                                                score = commonWords * 100;
                                            }
                                        }

                                        if (score > bestScore) {
                                            bestScore = score;
                                            bestMatch = correctAns;
                                        }
                                    });

                                    // Show best match if found, otherwise show any unused answer
                                    if (bestMatch) {
                                        hintAnswer = bestMatch;
                                        shownHints.add(normalizeText(hintAnswer));
                                    } else {
                                        // Fallback: show an unused answer
                                        const unusedAnswer = q.correctAnswers.find(correctAns => {
                                            const normCorrect = normalizeText(correctAns);
                                            if (shownHints.has(normCorrect)) return false;
                                            return !normalizedUserAnswers.some(userAns =>
                                                userAns === normCorrect ||
                                                userAns.includes(normCorrect) ||
                                                normCorrect.includes(userAns)
                                            );
                                        });
                                        hintAnswer = unusedAnswer;
                                        if (hintAnswer) {
                                            shownHints.add(normalizeText(hintAnswer));
                                        }
                                    }
                                }
                            } else if (q.correctAnswers) {
                                // Labeled input: show positional correct answer
                                hintAnswer = q.correctAnswers[i];
                            }

                            if (hintAnswer) {
                                showCorrect = `<div class="correct-answer-hint">✓ Richtige Antwort: ${parseUnderlines(hintAnswer)}</div>`;
                            }
                        } else if (isThisCorrect && userValue.trim().length > 0) {
                            // Even if correct, show the official answer for learning
                            let officialAnswer;

                            if (q.numInputs === 1 && q.correctAnswers && q.correctAnswers.length > 1) {
                                // Single input with multiple acceptable answers - show first one
                                officialAnswer = q.correctAnswers[0];
                            } else if (q.alternativeAnswers && !q.inputLabels && q.numInputs > 1) {
                                // Order-agnostic multi-input: find BEST match
                                const normUser = normalizeText(userValue);
                                const allAlternatives = q.alternativeAnswers.flat();
                                let bestMatch = null;
                                let bestScore = 0;

                                allAlternatives.forEach(alt => {
                                    const normAlt = normalizeText(alt);
                                    let score = 0;

                                    if (normUser === normAlt) {
                                        score = 1000;
                                    } else if (normUser.includes(normAlt)) {
                                        score = 500 + normAlt.length;
                                    } else if (normAlt.includes(normUser)) {
                                        score = 400 + normUser.length;
                                    } else if (fuzzyMatch(userValue, alt)) {
                                        score = 300;
                                    }

                                    if (score > bestScore) {
                                        bestScore = score;
                                        bestMatch = alt;
                                    }
                                });

                                officialAnswer = bestMatch;
                            } else if (q.correctAnswers && !q.inputLabels && q.numInputs > 1) {
                                // Order-agnostic correctAnswers: find BEST match
                                const normUser = normalizeText(userValue);
                                let bestMatch = null;
                                let bestScore = 0;

                                q.correctAnswers.forEach(ans => {
                                    const normAns = normalizeText(ans);
                                    let score = 0;

                                    if (normUser === normAns) {
                                        score = 1000;
                                    } else if (normUser.includes(normAns)) {
                                        score = 500 + normAns.length;
                                    } else if (normAns.includes(normUser)) {
                                        score = 400 + normUser.length;
                                    } else if (fuzzyMatch(userValue, ans)) {
                                        score = 300;
                                    }

                                    if (score > bestScore) {
                                        bestScore = score;
                                        bestMatch = ans;
                                    }
                                });

                                officialAnswer = bestMatch;
                            } else if (q.correctAnswers) {
                                // Positional: use position-specific answer
                                officialAnswer = q.correctAnswers[i];
                            } else if (q.alternativeAnswers && q.inputLabels) {
                                // Labeled alternativeAnswers: use position-specific alternatives (first one)
                                officialAnswer = q.alternativeAnswers[i] ? q.alternativeAnswers[i][0] : null;
                            }

                            // For AI-validated fields without text match, find best semantic match
                            if (!officialAnswer && aiValidationResults[q.id] && aiValidationResults[q.id].fieldResults && aiValidationResults[q.id].fieldResults[i] && aiValidationResults[q.id].fieldResults[i].usedAI && aiValidationResults[q.id].fieldResults[i].valid) {
                                // Find best match by checking user answer against all correct answers
                                if (q.correctAnswers && !q.inputLabels && q.numInputs > 1) {
                                    const normUser = normalizeText(userValue);
                                    let bestMatch = null;
                                    let bestScore = 0;

                                    q.correctAnswers.forEach(ans => {
                                        const normAns = normalizeText(ans);
                                        // Calculate similarity even for non-exact matches
                                        let score = 0;
                                        const words1 = normUser.split(/\s+/);
                                        const words2 = normAns.split(/\s+/);
                                        const commonWords = words1.filter(w => words2.some(w2 => w.includes(w2) || w2.includes(w))).length;
                                        score = commonWords * 10;

                                        if (score > bestScore) {
                                            bestScore = score;
                                            bestMatch = ans;
                                        }
                                    });

                                    officialAnswer = bestMatch || q.correctAnswers[0];
                                } else if (q.correctAnswers) {
                                    officialAnswer = q.correctAnswers[i] || q.correctAnswers[0];
                                }
                            }

                            // Always show official answer when validated (for learning purposes)
                            if (officialAnswer) {
                                const wasAIValidated = (q.numInputs === 1 && aiValidationResults[q.id] && aiValidationResults[q.id].usedAI) ||
                                                      (q.numInputs > 1 && aiValidationResults[q.id] && aiValidationResults[q.id].fieldResults && aiValidationResults[q.id].fieldResults[i] && aiValidationResults[q.id].fieldResults[i].usedAI);
                                const hintClass = wasAIValidated ? 'ai-match-hint' : 'learning-hint';
                                const hintIcon = '📖';
                                showCorrect = `<div class="${hintClass}">${hintIcon} Offizielle Antwort: <strong>${parseUnderlines(officialAnswer)}</strong></div>`;
                            }
                        }
                    }

                    const labelText = q.inputLabels ? q.inputLabels[i] : `${i + 1}.`;
                    const placeholderText = ``;

                    return `
                        <div class="input-group">
                            <label>${labelText}</label>
                            <div style="width: 100%; min-width: 0;">
                                <input type="text"
                                       id="q${q.id}-input${i}"
                                       class="${inputClass}"
                                       value="${userValue}"
                                       data-qid="${q.id}"
                                       data-inputindex="${i}"
                                       ${isValidated ? 'disabled' : ''}
                                       placeholder="${placeholderText}"
                                       autocomplete="off">
                                ${showCorrect}
                            </div>
                        </div>
                    `;
                }).join('');
                })()}
            </div>
        `;
    } else {
        // Original multiple choice rendering
        if (isValidated) {
            const userAnswer = [...answers[q.id]].sort();
            const correctAnswer = [...q.correct].sort();
            isCorrect = JSON.stringify(userAnswer) === JSON.stringify(correctAnswer);
        }

        questionHTML = `
            <div class="question">
                <h3>Q${q.id}: ${parseUnderlines(q.question)}</h3>
                ${isValidated ? `<div class="feedback-banner ${isCorrect ? 'correct' : 'incorrect'}">
                    ${isCorrect ? '✓ Correct!' : '✗ Incorrect!'}
                    <div class="score-display">${answers[q.id].length > 0 ?
                        `Sie haben ${isCorrect ? 'alle' : 'einige der'} richtigen Antworten` :
                        'Keine Antworts selected'}</div>
                </div>` : ''}
                ${q.options.map((opt, i) => {
                    const isSelected = answers[q.id].includes(i);
                    const isCorrectOpt = q.correct.includes(i);
                    let optionClass = 'option';
                    let marker = '';

                    if (isValidated) {
                        if (isCorrectOpt) {
                            optionClass += ' correct-answer';
                            marker = '✓ ';
                        } else if (isSelected && !isCorrectOpt) {
                            optionClass += ' incorrect-answer';
                            marker = '✗ ';
                        }
                    }

                    return `
                        <div class="${optionClass}">
                            <input type="checkbox" id="q${q.id}-${i}"
                                   data-qid="${q.id}"
                                   data-optindex="${i}"
                                   ${isSelected ? 'checked' : ''}
                                   ${isValidated ? 'disabled' : ''}>
                            <label for="q${q.id}-${i}">${marker}${parseUnderlines(opt)}</label>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    quizDiv.innerHTML = questionHTML;

    // Add explanation BELOW question/answer area, ONLY when answer is incorrect
    if (isValidated && !isCorrect && q.explanation) {
        const explanationHTML = `
            <div class="explanation-container">
                <button onclick="toggleExplanation(${q.id})" class="explanation-toggle" id="explanation-btn-${q.id}">
                    Erklärung anzeigen
                </button>
                <div class="explanation" id="explanation-${q.id}" style="display:none;">
                    <div class="explanation-header">📖 Detailed Explanation</div>
                    <div class="explanation-content">${formatExplanation(q.explanation)}</div>
                    ${q.explanationUrl ? `<a href="${q.explanationUrl}" target="_blank" class="explanation-link">→ Read full explanation</a>` : ''}
                </div>
            </div>
        `;
        quizDiv.innerHTML += explanationHTML;
    }

    document.getElementById('current').textContent = currentQuestionIndex + 1;

    const prevBtn = document.getElementById('prev');
    const postponeBtn = document.getElementById('postpone');
    const nextBtn = document.getElementById('next');
    const submitBtn = document.getElementById('submit');

    prevBtn.style.display = currentQuestionIndex === 0 ? 'none' : 'inline-block';

    postponeBtn.style.display = postponedQuestionIds.has(q.id) ? 'none' : 'inline-block';
    postponeBtn.disabled = postponedQuestionIds.has(q.id);

    if (currentQuestionIndex === questionSequence.length - 1) {
        if (isValidated) {
            nextBtn.style.display = 'none';
            submitBtn.style.display = 'inline-block';
        } else {
            nextBtn.style.display = 'inline-block';
            nextBtn.innerHTML = '<u>W</u>eiter →';
            submitBtn.style.display = 'none';
        }
    } else {
        nextBtn.style.display = 'inline-block';
        nextBtn.innerHTML = isValidated ? '<u>W</u>eiter →' : '<u>W</u>eiter →';
        submitBtn.style.display = 'none';
    }

    // Attach event listeners to text inputs (programmatically, not inline)
    const textInputs = document.querySelectorAll('input[type="text"][data-qid]');
    textInputs.forEach(input => {
        const qid = parseInt(input.getAttribute('data-qid'));
        const inputIndex = parseInt(input.getAttribute('data-inputindex'));

        // Remove any existing listener (to avoid duplicates)
        input.oninput = null;

        // Attach new listener
        input.addEventListener('input', function(e) {
            updateTextAnswer(qid, inputIndex, e.target.value);
        });
    });

    // Attach event listeners to multiple choice checkboxes
    const checkboxes = document.querySelectorAll('input[type="checkbox"][data-qid]');
    checkboxes.forEach(checkbox => {
        const qid = parseInt(checkbox.getAttribute('data-qid'));
        const optIndex = parseInt(checkbox.getAttribute('data-optindex'));

        // Remove any existing listener
        checkbox.onchange = null;

        // Attach new listener
        checkbox.addEventListener('change', function(e) {
            toggleAnswer(qid, optIndex);
        });
    });
}

function updateTextAnswer(qId, inputIndex, value) {
    log(`[UPDATE] Q${qId} field ${inputIndex} = "${value}"`);
    if (!validatedQuestions.has(qId)) {
        answers[qId][inputIndex] = value;
        log(`[UPDATE] Saved. Full answer for Q${qId}:`, answers[qId]);
    } else {
        log(`[UPDATE] Q${qId} is validated, not updating`);
    }
}

function toggleAnswer(qId, optIndex) {
    log(`[TOGGLE] Q${qId} option ${optIndex}, validated:`, validatedQuestions.has(qId));
    if (!validatedQuestions.has(qId)) {
        if (!answers[qId].includes(optIndex)) {
            answers[qId].push(optIndex);
            log(`[TOGGLE] Added. Q${qId} now:`, answers[qId]);
            // Log to server
            fetch('/api/log', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    message: `Q${qId} option ${optIndex} selected`,
                    data: { questionId: qId, option: optIndex, action: 'add', current: answers[qId] }
                })
            }).catch(err => console.error('[TOGGLE] Log error:', err));
        } else {
            answers[qId] = answers[qId].filter(i => i !== optIndex);
            log(`[TOGGLE] Removed. Q${qId} now:`, answers[qId]);
            // Log to server
            fetch('/api/log', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    message: `Q${qId} option ${optIndex} deselected`,
                    data: { questionId: qId, option: optIndex, action: 'remove', current: answers[qId] }
                })
            }).catch(err => console.error('[TOGGLE] Log error:', err));
        }
    } else {
        log(`[TOGGLE] Q${qId} already validated, not updating`);
    }
}

function previousQuestion() {
    console.log('[PREV] Current index:', currentQuestionIndex);
    if (currentQuestionIndex > 0) {
        currentQuestionIndex--;
        console.log('[PREV] Moving to index:', currentQuestionIndex, 'Q' + questionSequence[currentQuestionIndex].id);
        // Log to server
        fetch('/api/log', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                message: `Navigate PREV to Q${questionSequence[currentQuestionIndex].id}`,
                data: { questionId: questionSequence[currentQuestionIndex].id, index: currentQuestionIndex }
            })
        }).catch(err => console.error('[PREV] Log error:', err));
        renderQuestion();
    } else {
        console.log('[PREV] Already at first question');
    }
}

function postponeQuestion() {
    const currentQ = questionSequence[currentQuestionIndex];

    if (postponedQuestionIds.has(currentQ.id)) {
        return;
    }

    postponedQuestionIds.add(currentQ.id);
    questionSequence.splice(currentQuestionIndex, 1);
    questionSequence.push(currentQ);

    renderQuestion();
}

async function nextQuestion() {
    const q = questionSequence[currentQuestionIndex];
    const nextBtn = document.getElementById('next');
    const originalText = nextBtn.textContent;

    console.log('[NEXT] Q' + q.id, 'validated:', validatedQuestions.has(q.id), 'type:', q.type, 'answers:', answers[q.id]);

    if (!validatedQuestions.has(q.id)) {
        // For text-input questions, validate with backend (includes AI)
        if (q.type === 'text-input') {
            console.log('[NEXT] Text-input local validation for Q' + q.id, 'answers:', answers[q.id]);

            const hasAnyAnswer = answers[q.id] && answers[q.id].some(a => a && a.trim().length > 0);

            if (hasAnyAnswer) {
                nextBtn.disabled = true;
                nextBtn.textContent = 'Prüfe Antwort...';

                // Local fuzzy / special-case first
                let result = localValidateTextAnswer(q, answers[q.id]);

                // If not valid and user provided Gemini key, try AI
                if (!result.valid && userGeminiKey) {
                    nextBtn.textContent = '🤖 Analysiere mit Gemini...';
                    if (q.numInputs === 1) {
                        const aiOk = await validateWithGemini(q.question, (q.correctAnswers || [''])[0], answers[q.id][0], userGeminiKey);
                        if (aiOk) {
                            result = { valid: true, usedAI: true };
                        }
                    } else {
                        // For multi, try AI on fields that failed (simplified)
                        // For full fidelity one could batch, but this keeps it working
                        result.usedAI = false; // mark if any AI used
                        // (advanced multi-AI can be added later)
                    }
                }

                aiValidationResults[q.id] = result;
                console.log('[NEXT] Local+AI result for Q' + q.id + ':', result);

                nextBtn.disabled = false;
                nextBtn.textContent = originalText;
            } else {
                console.log('[NEXT] Keine Antwort provided for Q' + q.id + ', marking as validated (empty)');
                aiValidationResults[q.id] = { valid: false, usedAI: false };
            }
        } else {
            // Multiple choice question - evaluate and log to server
            console.log(`[DEBUG] Q${q.id} validation - userAnswers:`, answers[q.id], 'q.correct:', q.correct);
            const userAnswer = [...answers[q.id]].sort();
            const correctAnswer = [...q.correct].sort();
            console.log(`[DEBUG] Q${q.id} after sort - userAnswer:`, userAnswer, 'correctAnswer:', correctAnswer);
            const isCorrect = JSON.stringify(userAnswer) === JSON.stringify(correctAnswer);
            console.log(`[DEBUG] Q${q.id} isCorrect:`, isCorrect);

            fetch('/api/log', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    message: `Q${q.id} validated (multiple choice) - ${isCorrect ? '✓ CORRECT' : '✗ INCORRECT'}`,
                    data: {
                        questionId: q.id,
                        userAnswers: answers[q.id],
                        correctAnswers: q.correct,
                        result: isCorrect ? 'CORRECT' : 'INCORRECT',
                        type: q.type
                    }
                })
            }).catch(err => console.error('[NEXT] Log error:', err));
        }

        validatedQuestions.add(q.id);
        console.log('[NEXT] Added Q' + q.id + ' to validatedQuestions, rendering');
        renderQuestion();
    } else {
        console.log('[NEXT] Q' + q.id + ' already validated, moving to next');
        if (currentQuestionIndex < questionSequence.length - 1) {
            currentQuestionIndex++;
            renderQuestion();
        }
    }
}

async function submitQuiz(isEarlyFinish = false) {
    console.log('[SUBMIT] Local client-side scoring, isEarlyFinish:', isEarlyFinish);

    if (timerInterval) {
        clearInterval(timerInterval);
    }

    if (!isEarlyFinish && !validatedQuestions.has(questionSequence[currentQuestionIndex].id)) {
        validatedQuestions.add(questionSequence[currentQuestionIndex].id);
        renderQuestion();
        return;
    }

    // Local scoring
    let score = 0;
    const results = [];

    for (const q of questionSequence) {
        let correct = false;
        let usedAI = false;
        const userAns = answers[q.id] || (q.type === 'text-input' ? Array(q.numInputs).fill('') : []);

        if (q.type === 'text-input') {
            const localResult = localValidateTextAnswer(q, userAns);
            correct = localResult.valid;
            usedAI = localResult.usedAI || false;
            // If we have a stored AI result that improved it, use that
            if (aiValidationResults[q.id] && aiValidationResults[q.id].valid) {
                correct = true;
                usedAI = aiValidationResults[q.id].usedAI || false;
            }
        } else {
            // Multiple choice
            const userSorted = [...(userAns || [])].filter(a => a !== '' && a != null).sort();
            const correctSorted = [...(q.correct || [])].sort();
            correct = JSON.stringify(userSorted) === JSON.stringify(correctSorted);
        }

        if (correct) score++;

        results.push({
            id: q.id,
            correct,
            question: q.question,
            type: q.type || 'multiple-choice',
            correctAnswers: q.correctAnswers || q.correct || [],
            userAnswers: userAns,
            usedAI,
            options: q.options
        });
    }

    const result = {
        score,
        total: questionSequence.length,
        results
    };

    console.log(`[SUBMIT] Local result: ${score}/${result.total}`);
    showResults(result, isEarlyFinish);
}

function finishEarly() {
    if (confirm('Möchten Sie den Test wirklich vorzeitig beenden? Unbeantwortete Fragen werden als falsch gewertet.')) {
        removeRefreshProtection();
        submitQuiz(true);
    }
}

function showResults(result, isEarlyFinish = false) {
    removeRefreshProtection();

    // Safety check
    if (!result || typeof result.score === 'undefined' || typeof result.total === 'undefined') {
        console.error('Invalid result object:', result);
        alert('Fehler: Ungültige Ergebnisdaten');
        location.reload();
        return;
    }

    document.getElementById('quiz').style.display = 'none';
    document.getElementById('navigation').style.display = 'none';
    document.getElementById('progress').style.display = 'none';
    document.getElementById('early-finish').style.display = 'none';

    const percentage = Math.round(result.score / result.total * 100);
    let timeStatus = '';
    if (timeRemaining === 0) {
        timeStatus = '<p style="color: red; font-weight: bold;">Zeit abgelaufen!</p>';
    } else if (isEarlyFinish) {
        timeStatus = '<p style="color: orange; font-weight: bold;">Test vorzeitig beendet</p>';
    }

    const detailedResults = result.results.map(r => {
        const question = questions.find(q => q.id === r.id);
        const isCorrect = r.correct;

        let answerHTML = '';
        if (r.type === 'text-input') {
            const aiNote = r.usedAI && isCorrect ?
                '<p style="color: #17a2b8; font-style: italic;">🤖 KI-Validierung: Ihre Antwort wurde als inhaltlich korrekt erkannt, auch wenn die Formulierung abweicht.</p>' : '';
            const correctAnswersList = (r.correctAnswers && Array.isArray(r.correctAnswers)) ?
                r.correctAnswers.map(ans => `<li>${parseUnderlines(ans)}</li>`).join('') :
                '<li><em>Keine richtigen Antworten verfügbar</em></li>';
            answerHTML = `
                <p><strong>Ihre Antworten:</strong></p>
                <ul>${r.userAnswers.map((ans, i) =>
                    `<li>${ans || '<em>Keine Antwort</em>'}</li>`
                ).join('')}</ul>
                ${aiNote}
                <p><strong>Richtige Antworten:</strong></p>
                <ul>${correctAnswersList}</ul>
            `;
        } else {
            const userAnswerText = (r.userAnswers.length > 0 && question && question.options) ?
                r.userAnswers.map(idx => parseUnderlines(question.options[idx])).join(', ') :
                '<em>Keine Antwort selected</em>';
            const correctAnswerText = (r.correctAnswers && question && question.options) ?
                r.correctAnswers.map(idx => parseUnderlines(question.options[idx])).join(', ') :
                '<em>N/A</em>';
            answerHTML = `
                <p><strong>Your answer:</strong> ${userAnswerText}</p>
                <p><strong>Correct answer:</strong> ${correctAnswerText}</p>
            `;
        }

        return `
            <div class="question ${isCorrect ? 'correct' : 'incorrect'}">
                <p><strong>Q${r.id}:</strong> ${parseUnderlines(r.question)}</p>
                ${answerHTML}
            </div>
        `;
    }).join('');

    document.getElementById('results').innerHTML = `
        <h2>Endergebnis: ${result.score}/${result.total}</h2>
        ${timeStatus}
        <p style="font-size: 2rem; color: ${result.score > result.total * 0.7 ? 'green' : 'red'}; text-align: center;">
            ${percentage}%
        </p>
        <p style="text-align: center; margin-top: 1rem;">
            Zeit benötigt: ${((timeLimit - timeRemaining) / 60).toFixed(1)} Minuten
        </p>

        <div style="margin-top: 2rem; text-align: center;">
            <button id="show-details-btn" onclick="toggleDetails()" style="padding: 0.75rem 2rem; font-size: 1rem; background: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer;">
                <u>D</u>etails anzeigen
            </button>
        </div>

        <div id="detailed-results" style="display: none; margin-top: 2rem;">
            ${detailedResults}
        </div>

        <div style="text-align: center; margin-top: 2rem;">
            <button id="restart-btn" onclick="location.reload()" style="padding: 1rem 2rem; font-size: 1.1rem; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;">
                <u>N</u>eu starten
            </button>
        </div>
    `;
}

function toggleDetails() {
    const detailsDiv = document.getElementById('detailed-results');
    const button = document.getElementById('show-details-btn');

    if (detailsDiv.style.display === 'none') {
        detailsDiv.style.display = 'block';
        button.innerHTML = 'Details ausblenden (<u>D</u>)';
        button.style.background = '#dc3545';
    } else {
        detailsDiv.style.display = 'none';
        button.innerHTML = '<u>D</u>etails anzeigen';
        button.style.background = '#6c757d';
    }
}

function toggleExplanation(questionId) {
    const explanationDiv = document.getElementById(`explanation-${questionId}`);
    const button = document.getElementById(`explanation-btn-${questionId}`);

    if (explanationDiv.style.display === 'none') {
        explanationDiv.style.display = 'block';
        button.textContent = 'Erklärung ausblenden';
    } else {
        explanationDiv.style.display = 'none';
        button.textContent = 'Erklärung anzeigen';
    }
}

// Toggle info tooltip
function toggleInfoTooltip(event) {
    event.stopPropagation();
    const tooltip = document.getElementById('info-tooltip');
    tooltip.classList.toggle('show');
}

// Close tooltip when clicking elsewhere
document.addEventListener('click', function(e) {
    const tooltip = document.getElementById('info-tooltip');
    if (tooltip && !e.target.closest('.info-icon')) {
        tooltip.classList.remove('show');
    }
});

// Start quiz functions - directly from selection screen
async function startTextOnlyQuiz() {
    const count = parseInt(document.getElementById('text-question-count').value) || 20;
    await startQuiz('text-only', count);
}

async function startAllQuiz() {
    await startQuiz('all', 100); // Fixed: always 100 questions (98 multiple-choice + 2 text-input)
}

async function startMaritimeQuiz() {
    const count = parseInt(document.getElementById('maritime-question-count').value) || 20;
    await startQuiz('maritime', count);
}

// Start quiz with selected mode and count
async function startQuiz(mode, count) {
    console.log('[START] Starting quiz with mode:', mode, 'count:', count);

    // Capture optional Gemini key
    const keyInput = document.getElementById('gemini-key');
    userGeminiKey = keyInput ? keyInput.value.trim() || null : null;
    console.log('[START] Gemini key provided:', !!userGeminiKey);

    // Hide selection screen, show quiz screen
    document.getElementById('question-type-selection').style.display = 'none';
    document.getElementById('quiz-screen').style.display = 'block';

    // Load questions with the selected mode and count
    await loadQuestions(mode, count);

    // Set timer: 1 hour for text-only/maritime, 2 hours for all questions (FIXED times)
    const minutes = (mode === 'text-only' || mode === 'maritime') ? 60 : 120;
    timeRemaining = minutes * 60;
    document.getElementById('timer').textContent = `Time: ${minutes}:00`;
}

// Don't auto-load questions - wait for user selection
// loadQuestions() is now called by startQuiz()

// Keyboard shortcuts for navigation
document.addEventListener('keydown', function(e) {
    // Check for Ctrl (Windows/Linux) or Cmd (Mac) key
    const modifierKey = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    // Quiz navigation shortcuts (only when quiz is active)
    if (isQuizActive && modifierKey) {
        switch(key) {
            case 'z': // Zurück
                e.preventDefault();
                const prevBtn = document.getElementById('prev');
                if (prevBtn && prevBtn.style.display !== 'none') {
                    previousQuestion();
                }
                break;
            case 'u': // Zurückstellen
                e.preventDefault();
                const postponeBtn = document.getElementById('postpone');
                if (postponeBtn && postponeBtn.style.display !== 'none') {
                    postponeQuestion();
                }
                break;
            case 'w': // Weiter
                e.preventDefault();
                const nextBtn = document.getElementById('next');
                if (nextBtn && nextBtn.style.display !== 'none') {
                    nextQuestion();
                }
                break;
            case 'a': // Abgeben
                e.preventDefault();
                const submitBtn = document.getElementById('submit');
                if (submitBtn && submitBtn.style.display !== 'none') {
                    submitQuiz();
                }
                break;
            case 'v': // Vorzeitig beenden
                e.preventDefault();
                const finishBtn = document.getElementById('finish-early');
                if (finishBtn && finishBtn.style.display !== 'none') {
                    finishEarly();
                }
                break;
        }
    }

    // Results screen shortcuts (with modifier key)
    if (!isQuizActive && modifierKey) {
        switch(key) {
            case 'v': // Toggle detailed results
                e.preventDefault();
                const detailsBtn = document.getElementById('show-details-btn');
                if (detailsBtn) {
                    toggleDetails();
                }
                break;
            case 'r': // Restart test
                e.preventDefault();
                const restartBtn = document.getElementById('restart-btn');
                if (restartBtn) {
                    location.reload();
                }
                break;
        }
    }
});
