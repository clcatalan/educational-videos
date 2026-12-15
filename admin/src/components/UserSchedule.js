import React, { useState, useEffect } from 'react';

// Most recent viewing session per lecture, keyed by lecture id.
// Sessions arrive newest first, so the first one seen for a lecture is its latest.
function latestSessionByLecture(sessions) {
  const latest = {};

  for (const session of sessions) {
    latest[session.lectureId] ??= session;
  }

  return latest;
}

const formatTimestamp = (timestamp) =>
  new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function LastQuiz({ review }) {
  if (!review) return <span className="admin-empty">Not taken yet</span>;

  return (
    <>
      <span className="attention-score">
        {review.lastCorrect}/{review.lastTotal} ({review.lastScorePct}%)
      </span>
      <span className="attention-detail">
        Grade {review.lastQuality} of 5 · {formatTimestamp(review.lastReviewedAt)}
      </span>
    </>
  );
}

function LastAttention({ session }) {
  if (!session) return <span className="admin-empty">Not tracked yet</span>;

  const minutes = Math.round(session.secondsTracked / 60);
  const lookAways = `${session.lookAwayEpisodes} look-away${session.lookAwayEpisodes === 1 ? '' : 's'}`;

  return (
    <>
      <span className="attention-score">{session.onScreenPct}% on screen</span>
      <span className="attention-detail">
        {lookAways} · {minutes}m tracked · {formatTimestamp(session.startedAt)}
      </span>
    </>
  );
}

// Average volume (0-100) heard during the last session
function AverageVolume({ session, field, muteLabel }) {
  if (!session) return <span className="admin-empty">Not tracked yet</span>;

  const volume = session[field];
  if (volume === null || volume === undefined) return <span className="admin-empty">Not recorded</span>;

  return (
    <>
      <span className="attention-score">{volume}%</span>
      <span className="attention-detail">{muteLabel}</span>
    </>
  );
}

// Shows "Unavailable" when that part of the data failed to load
const orUnavailable = (data, render) =>
  data === null ? <span className="admin-empty">Unavailable</span> : render(data);

/*
A participant's lectures, with their latest quiz and attention results.
Mirrors the participant app: an empty preference list means every lecture.
*/
function UserSchedule({ user, onBack }) {
  const [lectures, setLectures] = useState([]);
  const [attention, setAttention] = useState({});
  const [reviews, setReviews] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);

        const [lecturesResponse, attentionResponse, reviewsResponse] = await Promise.all([
          fetch('/api/lectures'),
          fetch(`/api/users/${user.id}/attention`),
          fetch(`/api/users/${user.id}/reviews`),
        ]);

        const lecturesData = await lecturesResponse.json();
        if (!lecturesResponse.ok) {
          throw new Error(lecturesData.message || 'Failed to fetch lectures');
        }

        setLectures(lecturesData);

        // Scores are optional here; the lectures still show if they fail
        try {
          if (!attentionResponse.ok) {
            throw new Error(`HTTP ${attentionResponse.status}`);
          }
          setAttention(latestSessionByLecture(await attentionResponse.json()));
        } catch (err) {
          console.error('Failed to fetch attention scores:', err);
          setAttention(null);
        }

        try {
          if (!reviewsResponse.ok) {
            throw new Error(`HTTP ${reviewsResponse.status}`);
          }
          const reviewsData = await reviewsResponse.json();
          setReviews(Object.fromEntries(reviewsData.map(review => [review.lectureId, review])));
        } catch (err) {
          console.error('Failed to fetch quiz reviews:', err);
          setReviews(null);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [user.id]);

  if (loading) {
    return <div className="loading">Loading lectures...</div>;
  }

  if (error) {
    return <div className="error-container"><h2>{error}</h2></div>;
  }

  const preferredIds = user.preferredLectureIds;
  const watchedAt = Object.fromEntries(user.watchedLectures.map(watched => [watched.id, watched.watchedAt]));

  const shownLectures = lectures
    .filter(lecture => preferredIds.length === 0 || preferredIds.includes(lecture.id));

  return (
    <div className="admin-portal-container">
      <button className="schedule-back-button" onClick={onBack}>← Back to Users</button>

      <h2>{user.username}'s Lectures</h2>
      <p className="admin-subtitle">
        {!user.preferencesSet
          ? 'Preferences not set yet, so every lecture is shown'
          : preferredIds.length === 0
            ? 'No preference, so every lecture is shown'
            : 'Lectures this participant selected'}
      </p>

      {shownLectures.length === 0 ? (
        <div className="admin-table-wrapper">
          <span className="admin-empty">No lectures to show</span>
        </div>
      ) : (
        <div className="lecture-schedule-list">
          {shownLectures.map(lecture => {
            const watched = Boolean(watchedAt[lecture.id]);

            return (
              <section key={lecture.id} className="admin-table-wrapper lecture-schedule-card">
                <div className="lecture-schedule-header">
                  <h3>{lecture.title}</h3>
                  <span className={`schedule-status ${watched ? 'schedule-watched' : 'schedule-not-watched'}`}>
                    {watched ? 'Watched' : 'Not watched'}
                  </span>
                </div>

                <table className="admin-table lecture-schedule-table">
                  <thead>
                    <tr>
                      <th>Most Recent Quiz</th>
                      <th>Attention (Last Session)</th>
                      <th>Avg Video Volume</th>
                      <th>Avg Audio Track Volume</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{orUnavailable(reviews, data => <LastQuiz review={data[lecture.id]} />)}</td>
                      <td>{orUnavailable(attention, data => <LastAttention session={data[lecture.id]} />)}</td>
                      <td>
                        {orUnavailable(attention, data => (
                          <AverageVolume session={data[lecture.id]} field="avgVideoVolume" muteLabel="Last session · muted = 0" />
                        ))}
                      </td>
                      <td>
                        {orUnavailable(attention, data => (
                          <AverageVolume session={data[lecture.id]} field="avgAudioVolume" muteLabel="Last session · paused = 0" />
                        ))}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default UserSchedule;
