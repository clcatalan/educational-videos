import StudyPlanPanel from './components/StudyPlanPanel';
import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import LectureList from './components/LectureList';
import LecturePlayer from './components/LecturePlayer';
import QuizPage from './components/QuizPage';
import PreferencesDialog from './components/PreferencesDialog';
import Login from './components/Login';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider, useAuth } from './context/AuthContext';

function Header({ showPreferences, setShowPreferences }) {
  const { currentUser, logout } = useAuth();

  return (
    <header className="app-header">
      <div className="header-top-row">
        {currentUser && (
          <button className="preferences-button" onClick={() => setShowPreferences(true)}>
            ⚙️ Set Preferences
          </button>
        )}
        {currentUser && (
          <div className="user-badge">
            <span>👤 {currentUser.username}</span>
            <button className="logout-button" onClick={logout}>Log Out</button>
          </div>
        )}
      </div>
      <h1>📚 Educational Lecture Platform</h1>
      <p>Expand your knowledge with expert-led courses</p>
    </header>
  );
}

function AppRoutes() {
  const { currentUser, savePreferences } = useAuth();
  const [showPreferences, setShowPreferences] = useState(false);

  const handleSavePreferences = async (selectedIds) => {
    await savePreferences(selectedIds);
    setShowPreferences(false);
  };

  return (
    <div className="App">
      <Header showPreferences={showPreferences} setShowPreferences={setShowPreferences} />
      {currentUser && showPreferences && (
        <PreferencesDialog
          onClose={() => setShowPreferences(false)}
          onSave={handleSavePreferences}
          initialSelectedIds={currentUser?.preferredLectureIds || []}
        />
      )}
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={
          <ProtectedRoute>
            <><StudyPlanPanel participantId={currentUser.id} /><LectureList preferredIds={currentUser?.preferredLectureIds || []} /></>
          </ProtectedRoute>
        } />
        <Route path="/lecture/:id" element={
          <ProtectedRoute>
            <LecturePlayer />
          </ProtectedRoute>
        } />
        <Route path="/lecture/:id/pre-sleep-quiz" element={
          <ProtectedRoute>
            <QuizPage key="pre_sleep" phase="pre_sleep" />
          </ProtectedRoute>
        } />
        <Route path="/lecture/:id/delayed-post-sleep-quiz" element={
          <ProtectedRoute><QuizPage key="delayed_post_sleep" phase="delayed_post_sleep" /></ProtectedRoute>
        } />
        <Route path="/lecture/:id/post-sleep-quiz" element={
          <ProtectedRoute>
            <QuizPage key="post_sleep" phase="post_sleep" />
          </ProtectedRoute>
        } />
      </Routes>
    </div>
  );
}

function App() {
  return (
    <Router>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </Router>
  );
}

export default App;


