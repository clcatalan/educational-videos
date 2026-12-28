import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../utils/api';

export default function StudyPlanPanel({ participantId }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setPlan(null); setError('');
    apiFetch(`/api/users/${participantId}/study-plan`).then(async response => {
      if (!response.ok) throw new Error('Unable to load today�s study tasks.');
      return response.json();
    }).then(value => { if (active) setPlan(value); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [participantId]);
  if (error) return <section aria-label="Study tasks"><p role="alert">{error}</p></section>;
  if (!plan) return <section aria-label="Study tasks"><p>Loading study tasks�</p></section>;
  const quiz = (label, task, phase) => task?.required && <li>{label}: {task.items?.length ? task.items.map(item => <Link key={item.lectureId} to={`/lecture/${item.lectureId}/${phase}-quiz`}>Open quiz {item.position}</Link>) : 'Not available yet'}</li>;
  return <section aria-label="Study tasks">
    <h2>Today�s study tasks</h2>
    <p>{plan.study?.status === 'active' ? `Study day ${plan.study.studyDay}` : `Study status: ${plan.study?.status || 'unavailable'}`}</p>
    {plan.configuration?.status !== 'ready' && <p>Your study setup is incomplete. Contact the research team.</p>}
    <ul>
      {plan.video?.required && <li>Video: {plan.video.item ? <Link to={`/lecture/${plan.video.item.lectureId}`}>Open video {plan.video.item.position}</Link> : 'Not available yet'}</li>}
      {quiz('Pre-sleep quiz',plan.preSleepQuizzes,'pre-sleep')}
      {quiz('First post-sleep quiz',plan.postSleepQuizzes,'post-sleep')}
      {plan.study?.protocolVersion === 'ureca-12-day-v2'
        ? quiz('Delayed quiz', plan.dailyQuizzes, 'delayed-post-sleep')
        : plan.dailyQuizzes?.required && <li>Scheduled quizzes: {plan.dailyQuizzes.items?.length ? 'Scheduled; please contact the research team until this quiz is enabled.' : 'Not available yet'}</li>}
    </ul>
  </section>;
}

