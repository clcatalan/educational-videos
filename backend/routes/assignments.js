const express = require("express");
const db = require("../db");
const { learningCues } = require("../data/learningCues");

const router = express.Router();

const CONTROL_CUE_ID = "whitenoise";

/*
Assign a playlist to a lecture
*/
router.post("/", async (req, res) => {
  try {
    const { lectureId, playlistId } = req.body;

    if (!lectureId || !playlistId) {
      return res.status(400).json({
        success: false,
        message: "lectureId and playlistId are required",
      });
    }

    if (!learningCues[playlistId]) {
      return res.status(400).json({
        success: false,
        message: "Unknown learning cue",
      });
    }

    // Control participants only hear white noise; TMR groups get the normal cues
    const userId = req.header("x-user-id");
    const userResult = /^\d+$/.test(userId ?? "")
      ? await db.query("SELECT study_group FROM users WHERE id = $1", [userId])
      : { rows: [] };
    const isControl = userResult.rows[0]?.study_group === "CONTROL";

    if (isControl !== (playlistId === CONTROL_CUE_ID)) {
      return res.status(400).json({
        success: false,
        message: isControl
          ? "Control participants can only use white noise"
          : "White noise is only for control participants",
      });
    }

    // lecture_playlist holds each lecture's shared TMR cue, so the control
    // group's white noise is not stored there (it would replace that cue
    // for everyone and could only ever belong to one lecture)
    if (isControl) {
      return res.json({
        success: true,
        message: "White noise selected",
      });
    }

    // Each cue can only belong to one lecture
    const taken = await db.query(
      `SELECT lecture_id FROM lecture_playlist
       WHERE playlist_id = $1 AND lecture_id <> $2`,
      [playlistId, lectureId]
    );

    if (taken.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This learning cue is already assigned to another lecture",
      });
    }

    // Insert or update assignment
    await db.query(
      `
      INSERT INTO lecture_playlist
      (lecture_id, playlist_id)
      VALUES ($1,$2)
      ON CONFLICT (lecture_id)
      DO UPDATE
      SET playlist_id = EXCLUDED.playlist_id
      `,
      [lectureId, playlistId]
    );

    res.json({
      success: true,
      message: "Playlist assigned successfully",
    });

  } catch (err) {
    console.error(err);

    res.status(500).json({
      success: false,
      message: "Failed to assign playlist",
    });
  }
});

/*
Get all playlist assignments
*/
router.get("/", async (req, res) => {
  try {
    const result = await db.query(`
      SELECT lecture_id, playlist_id
      FROM lecture_playlist
    `);

    res.json(result.rows);

  } catch (err) {
    console.error(err);

    res.status(500).json({
      success: false,
      message: "Failed to fetch assignments",
    });
  }
});

module.exports = router;
