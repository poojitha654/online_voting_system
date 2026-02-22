import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/card';
import { Camera, Check, ArrowLeft, ScanFace, X, CheckCircle2, Volume2, VolumeX, Vote, PartyPopper } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const VotingPage = () => {
  const navigate = useNavigate();
  const { electionId } = useParams();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [candidates, setCandidates] = useState([]);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [stream, setStream] = useState(null);
  const [showCamera, setShowCamera] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verificationError, setVerificationError] = useState("");
  const [videoReady, setVideoReady] = useState(false);
  const [step, setStep] = useState(1); // 1: Select, 2: Verify, 3: Confirm
  const [registeredImage, setRegisteredImage] = useState(null);
  const [showCelebration, setShowCelebration] = useState(false);

  const fetchCandidates = useCallback(async (token) => {
    try {
      const response = await axios.get(`${API}/elections/${electionId}/candidates`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const fetchedCandidates = response.data.candidates || [];
      // Append NOTA option
      const notaCandidate = {
        id: 'nota',
        name: 'NOTA (None Of The Above)',
        party: 'None',
        description: 'I do not wish to vote for any of the listed candidates.',
        image_url: null
      };
      setCandidates([...fetchedCandidates, notaCandidate]);
    } catch (error) {
      toast.error('Failed to load candidates');
    } finally {
      setLoading(false);
    }
  }, [electionId]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      navigate('/login');
      return;
    }

    fetchCandidates(token);
  }, [fetchCandidates, navigate]);

  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [stream]);

  const [isTTSActive, setIsTTSActive] = useState(true);

  const speak = (text) => {
    if (isTTSActive && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    }
  };

  useEffect(() => {
    if (step === 1 && !loading) {
      speak("Please select your candidate from the list below.");
    }
  }, [step, loading]);

  const startCamera = async () => {
    try {
      setVideoReady(false);
      setShowCamera(true);
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 }
      });
      setStream(mediaStream);
      setCapturedImage(null);
    } catch (error) {
      console.error('Camera error:', error);
      toast.error('Camera access denied. You can skip verification if needed.');
      setShowCamera(false);
      speak("Camera access failed. You can skip verification to continue.");
    }
  };

  useEffect(() => {
    if (showCamera && stream && videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.onloadedmetadata = () => {
        videoRef.current.play().catch(e => console.error("Error playing video:", e));
        setTimeout(() => setVideoReady(true), 500);
        speak("Verification camera active. Please verify your identity to vote.");
      };
    }
  }, [showCamera, stream]);

  // Fetch voter details when entering Step 2
  useEffect(() => {
    const fetchVoterDetails = async () => {
      if (step === 2) {
        try {
          const userStr = localStorage.getItem('user');
          if (!userStr) return;
          const user = JSON.parse(userStr);

          const response = await axios.post(`${API}/auth/face-preview`, { email: user.email });
          if (response.data.success) {
            setRegisteredImage(response.data.face_image);
          }
        } catch (e) {
          console.error("Error fetching voter details:", e);
        }
      }
    };
    fetchVoterDetails();
  }, [step]);

  const capturePhoto = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (video && canvas) {
      if (!videoReady || video.videoWidth === 0) {
        toast.error('Camera still preparing. Please wait...');
        return;
      }

      setVerifying(true);
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');

      ctx.setTransform(-1, 0, 0, 1, canvas.width, 0);
      ctx.drawImage(video, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      const imageData = canvas.toDataURL('image/jpeg', 0.9);

      try {
        const token = localStorage.getItem('token');
        const response = await axios.post(`${API}/auth/verify-face`,
          { face_image: imageData },
          { headers: { Authorization: `Bearer ${token}` } }
        );

        if (response.data.success) {
          setVerificationError("");
          setCapturedImage(imageData);
          // Store the registered image for confirmation display
          if (response.data.registered_image) {
            setRegisteredImage(response.data.registered_image);
          }
          if (stream) {
            stream.getTracks().forEach(track => track.stop());
            setStream(null);
          }
          setShowCamera(false);
          toast.success('Identity Verified Successfully!');
          speak("Identity verified! Please review your selection before submitting.");
          setStep(3);
        } else {
          // IDENTITY MISMATCH
          setVerificationError(response.data.message || "WRONG PERSON DETECTED");
          toast.error(response.data.message || 'Verification Failed');
          speak(response.data.message || "Identity verification failed. You are not authorized to vote as this person.");
          // Stay in Step 2 but allow retry
          setCapturedImage(null);
          // Auto-reset camera for retry
          setTimeout(() => startCamera(), 3000);
        }
      } catch (error) {
        const errorMsg = error.response?.data?.detail || 'Verification error. Please try again.';
        toast.error(errorMsg);
        speak(errorMsg);
      } finally {
        setVerifying(false);
      }
    }
  };


  const handleSubmitVote = async () => {
    setSubmitting(true);
    speak("Submitting your vote. Please wait.");

    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(
        `${API}/vote`,
        {
          election_id: electionId,
          candidate_id: selectedCandidate.id,
          face_image: capturedImage || ""
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (response.data.success) {
        setShowCelebration(true);
        speak("Vote recorded successfully! Thank you for participating in the democratic process.");
        toast.success('Vote recorded successfully!');
        setTimeout(() => {
          navigate('/dashboard');
        }, 5000);
      }
    } catch (error) {
      const message = error.response?.data?.detail || 'Vote submission failed';
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8fafc]">
        <div className="spinner border-t-[#1e3a8a] w-12 h-12"></div>
        <p className="mt-4 text-[#1e3a8a] font-semibold animate-pulse">Loading Election Details...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] py-12 px-4 animate-fade-in">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <Button
            onClick={() => navigate('/dashboard')}
            variant="outline"
            className="rounded-full px-6 border-[#1e3a8a] text-[#1e3a8a] hover:bg-[#1e3a8a]/10"
          >
            <ArrowLeft className="mr-2 w-4 h-4" />
            Return to Dashboard
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const newState = !isTTSActive;
              setIsTTSActive(newState);
              if (newState) speak("Voice guidance enabled");
              else window.speechSynthesis.cancel();
            }}
            className="text-[#1e3a8a] border border-[#1e3a8a]/20"
          >
            {isTTSActive ? <Volume2 className="w-5 h-5 mr-2" /> : <VolumeX className="w-5 h-5 mr-2" />}
            {isTTSActive ? "Voice On" : "Voice Off"}
          </Button>
        </div>

        {/* Improved Progress Tracker */}
        <div className="mb-12 max-w-2xl mx-auto relative">
          <div className="flex items-center justify-between relative z-10">
            <div className={`flex flex-col items-center gap-2 ${step >= 1 ? 'text-[#1e3a8a]' : 'text-gray-400'}`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold shadow-lg transition-all duration-500 ${step >= 1 ? 'bg-[#1e3a8a] text-white scale-110' : 'bg-white text-gray-400'
                }`}>
                {step > 1 ? <Check className="w-6 h-6" /> : "1"}
              </div>
              <span className="text-xs font-bold uppercase tracking-wider">Candidate</span>
            </div>

            <div className={`h-1 flex-1 mx-4 rounded-full transition-all duration-500 ${step >= 2 ? 'bg-[#1e3a8a]' : 'bg-gray-200'}`}></div>

            <div className={`flex flex-col items-center gap-2 ${step >= 2 ? 'text-[#059669]' : 'text-gray-400'}`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold shadow-lg transition-all duration-500 ${step >= 2 ? 'bg-[#059669] text-white scale-110' : 'bg-white text-gray-400'
                }`}>
                {step > 2 ? <Check className="w-6 h-6" /> : "2"}
              </div>
              <span className="text-xs font-bold uppercase tracking-wider">Verify</span>
            </div>

            <div className={`h-1 flex-1 mx-4 rounded-full transition-all duration-500 ${step >= 3 ? 'bg-[#1e3a8a]' : 'bg-gray-200'}`}></div>

            <div className={`flex flex-col items-center gap-2 ${step >= 3 ? 'text-[#ea580c]' : 'text-gray-400'}`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold shadow-lg transition-all duration-500 ${step >= 3 ? 'bg-[#ea580c] text-white scale-110' : 'bg-white text-gray-400'
                }`}>
                3
              </div>
              <span className="text-xs font-bold uppercase tracking-wider">Submit</span>
            </div>
          </div>
        </div>

        {/* Step 1: Select Candidate */}
        {step === 1 && (
          <div className="animate-scale-in">
            <h2 className="text-3xl font-bold text-[#1e3a8a] mb-8 text-center" style={{ fontFamily: 'Merriweather, serif' }}>
              Choose Your Representative
            </h2>

            <div className="grid md:grid-cols-2 gap-6">
              {candidates.map((candidate) => (
                <Card
                  key={candidate.id}
                  onClick={() => {
                    setSelectedCandidate(candidate);
                    setStep(2);
                  }}
                  className={`cursor-pointer transition-all duration-500 hover:shadow-2xl border-2 hover-card ${selectedCandidate?.id === candidate.id
                    ? 'border-[#059669] bg-[#059669]/5 shadow-xl'
                    : 'border-transparent'
                    }`}
                >
                  <CardContent className="p-8">
                    <div className="flex items-center gap-6">
                      <div className="relative">
                        {candidate.image_url ? (
                          <img
                            src={candidate.image_url}
                            alt={candidate.name}
                            className="w-24 h-24 rounded-full object-cover border-4 border-white shadow-md transition-transform hover:scale-105"
                          />
                        ) : (
                          <div className="w-24 h-24 rounded-full bg-slate-200 flex items-center justify-center text-slate-400 border-4 border-white shadow-md">
                            <ScanFace className="w-10 h-10" />
                          </div>
                        )}
                        {selectedCandidate?.id === candidate.id && (
                          <div className="absolute -top-2 -right-2 bg-[#059669] text-white rounded-full p-2 shadow-lg z-20">
                            <Check className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-bold text-[#059669] uppercase tracking-widest mb-1">{candidate.party}</p>
                        <h3 className="text-2xl font-bold text-gray-900">{candidate.name}</h3>
                        <p className="text-gray-500 mt-1">Click to select</p>
                        {candidate.description && (
                          <div className="mt-3 p-3 bg-white/50 rounded-xl border border-gray-100/50">
                            <p className="text-sm text-[#1e3a8a] italic leading-snug">
                              <strong>Note:</strong> {candidate.description}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Step 2: Face Verification */}
        {step === 2 && (
          <div className="max-w-2xl mx-auto animate-scale-in">
            <Card className="glass border-t-8 border-t-[#059669] shadow-2xl">
              <CardContent className="p-10 text-center">
                <ScanFace className="w-20 h-20 text-[#059669] mx-auto mb-6" />
                <h2 className="text-2xl font-bold mb-4">Biometric Verification</h2>
                <p className="text-gray-600 mb-8">
                  Please verify your identity before casting your vote for <span className="text-[#059669] font-bold">{selectedCandidate?.name}</span>.
                </p>

                {!showCamera && (
                  <div className="space-y-4">
                    {verificationError && (
                      <div className="mb-6 p-6 bg-red-50 border-2 border-red-500 rounded-2xl animate-bounce">
                        <X className="w-12 h-12 text-red-600 mx-auto mb-2" />
                        <h3 className="text-xl font-bold text-red-700">IDENTITY MISMATCH</h3>
                        <p className="text-red-600 font-medium">{verificationError}</p>
                        <p className="text-xs text-red-500 mt-2 italic">Fraudulent voting attempts are recorded and reported.</p>
                      </div>
                    )}
                    <Button
                      onClick={() => {
                        setVerificationError("");
                        startCamera();
                      }}
                      className="bg-[#059669] hover:bg-[#047857] text-white px-10 py-8 text-xl rounded-2xl shadow-xl transition-all hover:scale-105"
                    >
                      <Camera className="mr-3 w-6 h-6" />
                      {verificationError ? "Retry Identity Verification" : "Begin Face Verification"}
                    </Button>
                  </div>
                )}

                {showCamera && (
                  <div className="space-y-6 animate-scale-in">
                    {registeredImage && (
                      <div className="flex items-center justify-center gap-4 mb-2 p-4 bg-blue-50/50 rounded-3xl border border-blue-100 shadow-sm">
                        <img src={registeredImage} alt="Registered" className="w-20 h-20 rounded-2xl object-cover border-2 border-white shadow-md" />
                        <div className="text-left">
                          <p className="text-sm font-bold text-[#1e3a8a]">Registered Identity Documents</p>
                          <p className="text-xs text-blue-600">The system will match your live face against this record.</p>
                        </div>
                      </div>
                    )}
                    <div className="relative bg-black rounded-3xl overflow-hidden aspect-video shadow-2xl border-4 border-[#059669]/20">
                      <video
                        ref={videoRef} onCanPlay={() => setVideoReady(true)}
                        autoPlay playsInline muted
                        className={`w-full h-full object-cover ${videoReady ? 'opacity-100' : 'opacity-0'} transition-opacity duration-500`}
                      />
                      {!videoReady && <div className="spinner w-12 h-12 border-4"></div>}
                      {videoReady && <div className="scan-line"></div>}
                    </div>
                    <div className="flex gap-4">
                      <Button
                        onClick={capturePhoto}
                        disabled={!videoReady || verifying}
                        className="flex-1 bg-[#1e3a8a] hover:bg-[#1e40af] text-white py-8 text-xl rounded-2xl shadow-xl transition-all"
                      >
                        {verifying ? (
                          <div className="flex items-center gap-2">
                            <div className="spinner w-5 h-5 border-2"></div>
                            <span>Verifying...</span>
                          </div>
                        ) : (
                          videoReady ? 'Verify & Continue' : 'Preparing Camera...'
                        )}
                      </Button>
                      <Button onClick={() => setStep(1)} variant="outline" className="py-8 px-8 rounded-2xl">
                        Back
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Step 3: Confirm Vote */}
        {step === 3 && selectedCandidate && (
          <div className="max-w-2xl mx-auto animate-scale-in">
            <Card className="glass border-t-8 border-t-[#ea580c] shadow-2xl">
              <CardContent className="p-10 space-y-8">
                <div className="text-center">
                  <h2 className="text-3xl font-bold text-gray-900 mb-2">Review Your Selection</h2>
                  <p className="text-gray-500">Your vote is final after submission.</p>
                </div>

                <div className="bg-white/50 border border-gray-100 p-8 rounded-3xl shadow-inner text-center">
                  <div className="flex justify-center gap-4 mb-6">
                    {/* Display both for comparison */}
                    <div className="text-center">
                      <p className="text-xs font-bold text-gray-400 mb-2 uppercase">Registered Image</p>
                      {registeredImage ? (
                        <img src={registeredImage} alt="Registered" className="w-24 h-24 rounded-2xl object-cover border-2 border-gray-200 shadow-md" />
                      ) : (
                        <div className="w-24 h-24 rounded-2xl bg-gray-100 flex items-center justify-center border-2 border-dashed border-gray-300">
                          <ScanFace className="text-gray-400 w-8 h-8" />
                        </div>
                      )}
                    </div>
                    <div className="text-center">
                      <p className="text-xs font-bold text-gray-400 mb-2 uppercase">Live Verification</p>
                      <img src={capturedImage} alt="Verified" className="w-24 h-24 rounded-2xl object-cover border-2 border-[#059669] shadow-md" />
                    </div>
                  </div>

                  <h3 className="text-3xl font-black text-gray-900 mb-1">{selectedCandidate.name}</h3>
                  <p className="text-xl font-bold text-[#059669] uppercase tracking-[0.2em]">{selectedCandidate.party}</p>

                  <div className="mt-8 flex items-center justify-center gap-2 text-[#059669] bg-[#059669]/10 py-3 px-6 rounded-full w-max mx-auto border border-[#059669]/20">
                    <CheckCircle2 className="w-5 h-5" />
                    <span className="font-bold">Identity Confirmed</span>
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <Button
                    onClick={() => {
                      setStep(1);
                      setCapturedImage(null);
                    }}
                    variant="outline"
                    className="flex-1 py-10 rounded-3xl text-lg font-bold border-2"
                  >
                    Change Candidate
                  </Button>
                  <Button
                    onClick={handleSubmitVote}
                    disabled={submitting}
                    className="flex-1 bg-[#059669] hover:bg-[#047857] text-white py-10 rounded-3xl text-xl font-black shadow-2xl transition-all hover:scale-105"
                  >
                    {submitting ? (
                      <div className="spinner border-white w-6 h-6"></div>
                    ) : (
                      <div className="flex flex-col items-center">
                        <Check className="w-6 h-6 mb-1" />
                        <span>Confirm Vote</span>
                      </div>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        <canvas ref={canvasRef} style={{ display: 'none' }} />

        {/* Celebration Overlay */}
        {showCelebration && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1e3a8a]/95 backdrop-blur-md animate-fade-in">
            <div className="text-center p-12 bg-white rounded-[3rem] shadow-2xl animate-scale-in max-w-lg mx-4 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-green-400 via-blue-500 to-purple-500"></div>
              <div className="confetti-container">
                {[...Array(20)].map((_, i) => (
                  <div key={i} className={`confetti-piece bg-[${['#22c55e', '#3b82f6', '#f59e0b', '#ef4444'][i % 4]}]`}
                    style={{
                      left: `${Math.random() * 100}%`,
                      animationDelay: `${Math.random() * 3}s`,
                      backgroundColor: ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444'][i % 4]
                    }}></div>
                ))}
              </div>

              <div className="relative z-10">
                <div className="w-24 h-24 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6 animate-bounce">
                  <CheckCircle2 className="w-16 h-16 text-green-600" />
                </div>
                <h2 className="text-4xl font-black text-[#1e3a8a] mb-4">Vote Confirmed!</h2>
                <p className="text-xl text-gray-600 mb-8 font-medium">Your voice has been successfully recorded in the system.</p>
                <div className="flex items-center justify-center gap-3 py-4 px-6 bg-green-50 rounded-2xl border border-green-100 inline-flex">
                  <PartyPopper className="w-6 h-6 text-green-600" />
                  <span className="text-green-800 font-bold">Successfully Registered!</span>
                </div>
                <p className="mt-8 text-gray-400 text-sm italic">Returning to dashboard in a moment...</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VotingPage;
