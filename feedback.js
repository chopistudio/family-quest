const feedbackForm = document.getElementById('feedback-form');
const feedbackStatus = document.getElementById('feedback-status');
const feedbackSubmitButton = feedbackForm.querySelector('button[type="submit"]');

function showFeedbackStatus(message, colorClass) {
  feedbackStatus.textContent = message;
  feedbackStatus.classList.remove('text-slate-700', 'text-emerald-700', 'text-rose-700');
  feedbackStatus.classList.add(colorClass);
}

feedbackForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const name = document.getElementById('feedback-name').value.trim();
  const email = document.getElementById('feedback-email').value.trim();
  const message = document.getElementById('feedback-message').value.trim();
  if (!message) {
    showFeedbackStatus('Please enter a message before submitting.', 'text-rose-700');
    return;
  }

  feedbackSubmitButton.disabled = true;
  feedbackSubmitButton.textContent = 'Submitting…';
  showFeedbackStatus('Submitting your feedback…', 'text-slate-700');

  try {
    const { error } = await window.familyQuestSupabase
      .from('feedback_submissions')
      .insert({ name: name || null, email: email || null, message });

    if (error) {
      console.error('Failed to submit feedback:', error);
      showFeedbackStatus('We couldn’t submit your feedback. Please try again later.', 'text-rose-700');
      return;
    }

    window.location.assign('feedback-thank-you.html');
  } catch (error) {
    console.error('Failed to submit feedback:', error);
    showFeedbackStatus('We couldn’t submit your feedback. Please try again later.', 'text-rose-700');
  } finally {
    feedbackSubmitButton.disabled = false;
    feedbackSubmitButton.textContent = 'Submit feedback';
  }
});
