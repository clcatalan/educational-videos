import React, { useEffect, useState } from "react";
import "../styles/LearningCue.css";
import lectureMusic from "../data/lectureMusic";
import { useAuth } from "../context/AuthContext";

const PREVIEW_SECONDS = 10;
const CONTROL_CUE_ID = "whitenoise";

// The cue must be picked and confirmed before the video can play,
// and is locked from then on so it can't change mid-video.
function LearningCue({ lectureId, onMusicChanged, locked, onConfirm }) {
  const { currentUser } = useAuth();
  // Control participants only get white noise; the TMR groups get the normal tracks
  const isControl = currentUser?.studyGroup === "CONTROL";
  const tracks = lectureMusic.filter((m) =>
    isControl ? m.id === CONTROL_CUE_ID : m.id !== CONTROL_CUE_ID
  );

  const [selectedMusic, setSelectedMusic] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [isOpen, setIsOpen] = useState(true);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    loadAssignments();
  }, [lectureId, isControl]);

  useEffect(() => {
    if (locked) setIsOpen(false);
  }, [locked]);

  // Keep the preview to the first few seconds of the track
  function limitPreview(e) {
    const audio = e.currentTarget;

    if (audio.currentTime >= PREVIEW_SECONDS) {
      audio.pause();
      audio.currentTime = 0;
    }
  }

  async function loadAssignments() {
    // White noise isn't a shared lecture assignment, so it's never "in use"
    if (isControl) {
      setAssignments([]);
      setSelectedMusic(tracks[0] || null);
      return;
    }

    try {
      const res = await fetch("http://localhost:5001/api/assignments");
      const data = await res.json();

      if (!res.ok || !Array.isArray(data)) {
        console.error("Failed to load assignments:", data);
        return;
      }

      setAssignments(data);

      const current = data.find(
        (a) => Number(a.lecture_id) === Number(lectureId)
      );

      const takenElsewhere = current && data.some(
        (a) =>
          a.playlist_id === current.playlist_id &&
          Number(a.lecture_id) !== Number(lectureId)
      );

      // Preselect the previous assignment; the user still has to confirm it.
      // Skip it if another lecture also holds that cue, since it's disabled here.
      if (current && !takenElsewhere) {
        const music = tracks.find(
          (m) => m.id === current.playlist_id
        );

        setSelectedMusic(music || null);
      } else {
        setSelectedMusic(null);
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function confirmMusic() {
    if (!selectedMusic) return;

    try {
      setConfirming(true);

      const res = await fetch("http://localhost:5001/api/assignments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": currentUser?.id,
        },
        body: JSON.stringify({
          lectureId,
          playlistId: selectedMusic.id,
        }),
      });

      const result = await res.json();

      if (!result.success) {
        alert(result.message);
        // Another lecture may have just taken this cue; refresh what's disabled
        await loadAssignments();
        return;
      }

      if (onMusicChanged) {
        onMusicChanged(selectedMusic);
      }

      if (onConfirm) {
        onConfirm(selectedMusic);
      }

      await loadAssignments();

    } catch (err) {
      console.error(err);
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className={`learning-cue ${locked ? "locked" : ""}`}>

      <div
        className="cue-header"
        onClick={() => {
          if (!locked) setIsOpen(!isOpen);
        }}
      >
        <div>
          <h3>🎵 Learning Cue</h3>

          <p>
            {locked && "🔒 "}
            {selectedMusic
              ? selectedMusic.name
              : "Select Background Music"}
          </p>
        </div>

        {!locked && (
          <span className={`arrow ${isOpen ? "open" : ""}`}>
            ▼
          </span>
        )}
      </div>

      {!locked && isOpen && (
        <div className="playlist-dropdown">

          {tracks.map((music) => {

            const assigned = assignments.find(
              (a) =>
                a.playlist_id === music.id &&
                Number(a.lecture_id) !== Number(lectureId)
            );

            const selected =
              selectedMusic &&
              selectedMusic.id === music.id;

            return (
              <div
                key={music.id}
                className={`playlist-item ${
                  assigned ? "disabled" : ""
                } ${selected ? "selected" : ""}`}
                onClick={() => {
                  if (!assigned) {
                    setSelectedMusic(music);
                  }
                }}
              >
                <span>
                  {selected && "✓ "}
                  {music.name}
                </span>

                {assigned && (
                  <span className="playlist-item-tag">In use</span>
                )}
              </div>

            );
          })}

        </div>
      )}

      {!locked && selectedMusic && (
        <div className="cue-preview">
          <span className="cue-preview-label">
            Preview ({PREVIEW_SECONDS}s)
          </span>

          {/* key gives each track a fresh element; <source> src changes are ignored */}
          <audio
            key={selectedMusic.file}
            controls
            className="cue-preview-player"
            onTimeUpdate={limitPreview}
            onSeeking={limitPreview}
          >
            <source src={selectedMusic.file} type="audio/mpeg" />
          </audio>
        </div>
      )}

      {!locked && (
        <div className="cue-confirm">
          <button
            className="cue-confirm-button"
            disabled={!selectedMusic || confirming}
            onClick={confirmMusic}
          >
            {confirming ? "Confirming..." : "Confirm track"}
          </button>
        </div>
      )}

    </div>
  );
}

export default LearningCue;
