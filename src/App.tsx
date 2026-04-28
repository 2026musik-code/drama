/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Play, Link as LinkIcon, Loader2, ArrowRight, PlayCircle, Share2, Film, Tv, ShieldAlert, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Hls from 'hls.js';
import muxjs from 'mux.js';

export default function App() {
  const [inputUrl, setInputUrl] = useState('https://www.dracinema.com/play/murka-putri-dunia-bawah-sulih-suara-dx_42000008365/1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [videoUrls, setVideoUrls] = useState<string[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<string>('');
  const [totalEpisodes, setTotalEpisodes] = useState<number>(0);
  const [currentEpisode, setCurrentEpisode] = useState<number>(1);
  const [baseUrl, setBaseUrl] = useState<string>('');
  
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{current: number, total: number}>({current: 0, total: 0});

  const videoRef = useRef<HTMLVideoElement>(null);

  const fetchVideoForEpisode = async (episodeNum: number, currentBase: string) => {
    setLoading(true);
    setError('');
    setVideoUrls([]);

    try {
      const path = `${currentBase}/${episodeNum}`;
      const res = await fetch(`/api/urls?videoPath=${encodeURIComponent(path)}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch video');
      }

      if (data.urls && data.urls.length > 0) {
        const sortedUrls = [...data.urls].sort((a, b) => {
          const qA = a.match(/quality=(\d+)/)?.[1] || '0';
          const qB = b.match(/quality=(\d+)/)?.[1] || '0';
          return parseInt(qB, 10) - parseInt(qA, 10);
        });
        
        setVideoUrls(sortedUrls);
        const quality720 = sortedUrls.find(u => u.includes('quality=720'));
        setSelectedQuality(quality720 || sortedUrls[0]); 
        
        if (data.totalEps) {
          setTotalEpisodes(data.totalEps);
        }
        setCurrentEpisode(episodeNum);
        
        // update url in input but don't fetch
        setInputUrl(`https://www.dracinema.com${path}`);
      } else {
        throw new Error('No video URLs found. The link might be invalid or expired.');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred while fetching the video.');
    } finally {
      setLoading(false);
    }
  };

  const fetchVideo = async (e?: React.FormEvent, directUrl?: string) => {
    if (e) e.preventDefault();
    const urlToFetch = directUrl || inputUrl;
    if (!urlToFetch) return;
    
    let path = urlToFetch;
    try {
      const parsed = new URL(urlToFetch);
      path = parsed.pathname + parsed.search;
    } catch (err) {
      // It might be just a path already
    }
    
    // Extract base URL and episode number
    const match = path.match(/^(.+?)\/(\d+)(\?.*)?$/);
    if (match) {
      const extractedBase = match[1];
      const epNum = parseInt(match[2], 10);
      setBaseUrl(extractedBase);
      fetchVideoForEpisode(epNum, extractedBase);
    } else {
      // Just try as is if it doesn't match standard pattern
      fetchVideoForEpisode(1, path);
    }
  };

  // Only proxy dramabos.asia which strictly requires the Referer header. 
  // Other CDNs (like farsunpteltd which use Cloudflare) will block the backend IP, 
  // so we must send them directly to the client which has a valid household IP.
  const needsProxy = selectedQuality && selectedQuality.includes('dramabos.asia/proxy');
  const currentVideoUrl = selectedQuality ? (needsProxy ? `/api/proxy?url=${encodeURIComponent(selectedQuality)}` : selectedQuality) : '';


  useEffect(() => {
    // Automatically load the default video on mount
    fetchVideo({ preventDefault: () => {} } as any);
  }, []);

  const [categories, setCategories] = useState<any[]>([]);

  useEffect(() => {
    if (videoRef.current && currentVideoUrl) {
      let actualVideoUrl = currentVideoUrl;
      if (actualVideoUrl.startsWith('/api/proxy?url=')) {
         actualVideoUrl = decodeURIComponent(actualVideoUrl.replace('/api/proxy?url=', ''));
      }
      
      const isHlsUrl = actualVideoUrl.includes('dramabos.asia/proxy') || actualVideoUrl.includes('.m3u8');

      if (isHlsUrl && Hls.isSupported()) {
        const hls = new Hls({
           debug: false,
           enableWorker: true
        });
        hls.loadSource(currentVideoUrl);
        hls.attachMedia(videoRef.current);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          videoRef.current?.play().catch(e => console.error("Auto-play prevented", e));
        });
        hls.on(Hls.Events.ERROR, (event, data) => {
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                console.error('fatal network error encountered, try to recover');
                hls.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                console.error('fatal media error encountered, try to recover');
                hls.recoverMediaError();
                break;
              default:
                hls.destroy();
                break;
            }
          }
        });

        return () => {
          hls.destroy();
        };
      } else if (isHlsUrl && videoRef.current.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS support (Safari, some mobile browsers)
        videoRef.current.src = currentVideoUrl;
        videoRef.current.addEventListener('loadedmetadata', () => {
          videoRef.current?.play().catch(e => console.error("Auto-play prevented", e));
        });
      } else {
        // Fallback or generic MP4
        videoRef.current.src = currentVideoUrl;
        videoRef.current.addEventListener('loadedmetadata', () => {
          videoRef.current?.play().catch(e => console.error("Auto-play prevented", e));
        });
      }
    }
  }, [currentVideoUrl]);

  useEffect(() => {
    // Attempt to load categories from our proxy endpoint
    fetch('/api/home')
      .then(res => res.json())
      .then(data => {
        if (data.categories) {
          setCategories(data.categories);
        }
      })
      .catch(err => console.error("Failed to load categories", err));
    
    // Auto fetch a default if inputUrl is present
    fetchVideo({ preventDefault: () => {} } as any);
  }, []);

  const handleDownload = async () => {
    if (!currentVideoUrl) return;
    setIsDownloading(true);
    setDownloadProgress({current: 0, total: 100});
    try {
      let actualVideoUrl = currentVideoUrl;
      const isProxied = actualVideoUrl.startsWith('/api/proxy?url=');
      if (isProxied) {
         actualVideoUrl = decodeURIComponent(actualVideoUrl.replace('/api/proxy?url=', ''));
      }
      
      const isHlsDownload = actualVideoUrl.includes('.m3u8') || actualVideoUrl.includes('dramabos.asia/proxy');

      if (!isHlsDownload) {
        // Direct MP4
        const a = document.createElement('a');
        a.href = currentVideoUrl;
        a.download = `Episode_${currentEpisode}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else if (isProxied) {
        // Backend FFmpeg pipeline for proxy-required CDNs (e.g. dramabos.asia)
        const dlUrl = `/api/download-ts?url=${encodeURIComponent(actualVideoUrl)}`;
        
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = `Episode_${currentEpisode}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        // Optional: show a mini delay since ffmpeg takes a few seconds to create the temp file
        await new Promise(r => setTimeout(r, 8000));
      } else {
        // Frontend fetch with Backend FFmpeg conversion for CDNs with CORS (e.g. farsunpteltd)
        // This is necessary because farsunpteltd uses Cloudflare which blocks datacenter IPs (like our backend),
        // so we must fetch the segments from the user's IP, then let the backend properly multiplex it to MP4.
        const res = await fetch(currentVideoUrl);
        const text = await res.text();
        const lines = text.split('\n');
        const segments = lines.filter(line => line.trim() && !line.startsWith('#') && !line.includes('.key')).map(l => l.trim());
        
        if (segments.length === 0) {
           throw new Error("No segments found to download.");
        }

        setDownloadProgress({current: 0, total: segments.length});
        
        const blobs: Blob[] = [];

        for (let i = 0; i < segments.length; i++) {
          let segUrl = segments[i];
          if (!segUrl.startsWith('http')) {
            const baseUrl = actualVideoUrl.substring(0, actualVideoUrl.lastIndexOf('/') + 1);
            segUrl = baseUrl + segUrl;
          }
          
          const segRes = await fetch(segUrl);
          if (!segRes.ok) throw new Error("Failed to fetch segment");
          
          const segBlob = await segRes.blob();
          blobs.push(segBlob);

          setDownloadProgress({current: i + 1, total: segments.length});
        }

        const mergedBlob = new Blob(blobs, { type: 'video/mp2t' });
        
        // Upload to backend for conversion
        setDownloadProgress({current: -1, total: -1}); // Signals "converting"
        
        const formData = new FormData();
        formData.append('video', mergedBlob, 'video.ts');
        
        const convertRes = await fetch('/api/convert', {
          method: 'POST',
          body: formData
        });
        
        if (!convertRes.ok) throw new Error("Conversion failed on server");
        
        const mp4Blob = await convertRes.blob();
        const blobUrl = URL.createObjectURL(mp4Blob);
        
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `Episode_${currentEpisode}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
      }
    } catch(e: any) {
      setError("Download failed: " + e.message);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="w-full min-h-screen bg-[#050505] text-[#e0e0e0] font-sans flex flex-col lg:h-screen lg:overflow-hidden select-none selection:bg-[#D4AF37]/30">
      {/* Navbar */}
      <nav className="h-16 px-6 md:px-8 border-b border-white/10 flex items-center justify-between bg-black/40 backdrop-blur-md shrink-0 sticky top-0 z-50">
        <div className="flex items-center gap-10">
          <div className="text-2xl font-bold tracking-tighter">
            <span className="text-[#D4AF37]">REALS</span><span className="text-white">FB</span>
          </div>
          <div className="hidden md:flex gap-6 text-sm font-medium text-white/60">
            <a href="#" className="text-[#D4AF37] border-b border-[#D4AF37] pb-1">Home</a>
            <a href="#" className="hover:text-white transition-colors">Dramas</a>
            <a href="#" className="hover:text-white transition-colors">Movies</a>
            <a href="#" className="hover:text-white transition-colors">Originals</a>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <div className="hidden sm:flex bg-white/5 border border-white/10 px-4 py-1.5 rounded-full items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-[#D4AF37] shadow-[0_0_8px_#D4AF37]"></div>
            <span className="text-xs font-mono uppercase tracking-widest text-white/80">Premium Member</span>
          </div>
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#D4AF37] to-[#8a6d1d] flex items-center justify-center text-xs font-bold text-black">
            JD
          </div>
        </div>
      </nav>

      {/* Main Content Layout */}
      <div className="flex-1 flex flex-col lg:flex-row lg:overflow-hidden relative pb-8 lg:pb-0">
        
        {/* Left/Main Column: Player and Controls */}
        <div className="flex-1 flex flex-col p-4 md:p-6 lg:pr-3 gap-4 lg:overflow-y-auto">
          
          {/* Video Container (Wider Aspect Ratio) */}
          <div className="relative w-full aspect-video bg-black rounded-2xl border border-white/5 overflow-hidden shadow-2xl shrink-0">
            <div className="absolute inset-0 bg-gradient-to-tr from-[#D4AF37]/10 to-[#8a6d1d]/10 blur-[100px] rounded-full pointer-events-none" />
            
            {videoUrls.length > 0 ? (
              <video
                ref={videoRef}
                controls
                playsInline
                className="absolute inset-0 z-10 w-full h-full object-contain bg-black"
              />
            ) : (
               <div className="absolute inset-0 bg-gradient-to-br from-[#1a1a1a] via-black to-[#0a0a0a] flex items-center justify-center z-10">
                 <div className="w-24 h-24 rounded-full bg-white/10 border border-white/20 backdrop-blur-sm flex items-center justify-center cursor-pointer hover:scale-105 transition-transform" onClick={() => { if(inputUrl) fetchVideo({ preventDefault: () => {} } as any); }}>
                   <div className="w-0 h-0 border-t-[12px] border-t-transparent border-l-[20px] border-l-[#D4AF37] border-b-[12px] border-b-transparent ml-2"></div>
                 </div>
               </div>
            )}
            
            {loading && (
              <div className="absolute inset-0 z-20 bg-black/60 backdrop-blur-sm flex items-center justify-center">
                 <Loader2 className="w-10 h-10 animate-spin text-[#D4AF37]" />
              </div>
            )}
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-red-500/10 border border-red-500/20 p-4 rounded-2xl flex gap-3 text-red-400 text-sm shrink-0"
              >
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <p>{error}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Description Section */}
          <div className="bg-white/5 rounded-2xl border border-white/5 p-4 md:p-6 flex flex-col gap-4 shrink-0 overflow-visible lg:overflow-y-auto">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="flex gap-4">
                <button className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-black font-bold rounded-lg text-sm transition-transform hover:scale-105 pointer-events-none">
                  <span>Stream Quality</span>
                </button>
                {currentVideoUrl && (
                  <button 
                    onClick={handleDownload}
                    disabled={isDownloading}
                    className="flex items-center gap-2 px-4 py-2 bg-white/10 hover:bg-white/20 text-white font-bold rounded-lg text-sm transition-transform hover:scale-105 disabled:opacity-50 disabled:scale-100"
                  >
                    {isDownloading ? (
                       <>
                         <Loader2 className="w-4 h-4 animate-spin" />
                         <span>
                            {downloadProgress.current === -1 ? 'Converting to MP4...' : `${downloadProgress.current} / ${downloadProgress.total}`}
                         </span>
                       </>
                    ) : (
                       <>
                         <Download className="w-4 h-4" />
                         <span>Download</span>
                       </>
                    )}
                  </button>
                )}
              </div>
              {videoUrls.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs tracking-tighter text-white/40 uppercase font-bold">
                  <span className="mr-2">Quality:</span>
                  {videoUrls.map((url) => {
                    const match = url.match(/quality=(\d+)/);
                    const label = match ? `${match[1]}p` : 'Auto';
                    const isSelected = selectedQuality === url;
                    return (
                      <span
                        key={url}
                        onClick={() => setSelectedQuality(url)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'text-[#D4AF37]' : 'hover:text-white'
                        }`}
                      >
                        {label} {match?.[1] === '1080' && '(FHD)'} {match?.[1] === '720' && '(HD)'}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
            
            <form onSubmit={fetchVideo} className="flex gap-3 mt-2">
              <div className="relative flex-1 group">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-neutral-500 group-focus-within:text-[#D4AF37] transition-colors">
                  <LinkIcon className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  placeholder="Paste dracinema URL here..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl py-3 pl-10 pr-4 text-white placeholder-neutral-600 focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/50 focus:border-[#D4AF37]/50 transition-all font-mono text-xs md:text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !inputUrl}
                className="bg-white/10 border border-white/10 text-white font-semibold rounded-xl px-4 flex items-center justify-center gap-2 hover:bg-white/20 hover:text-[#D4AF37] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed group whitespace-nowrap text-sm"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Load'}
              </button>
            </form>
          </div>

          {/* Movie Categories List (Geyser Kanan Kiri) */}
          <div className="flex flex-col gap-8 mt-4 pb-6">
            {categories.map((category, idx) => (
              <div key={idx} className="flex flex-col gap-3">
                <h3 className="text-lg font-bold text-white px-1 tracking-tight">{category.title}</h3>
                <div className="w-full overflow-x-auto pb-4 custom-scrollbar flex gap-4 select-text px-1">
                  {category.items.map((item, i) => (
                    <div 
                      key={i} 
                      onClick={() => {
                        setInputUrl(item.url);
                        fetchVideo(undefined, item.url);
                        // Scroll to top
                        const scrollParent = document.querySelector('.lg\\:overflow-y-auto');
                        if (scrollParent) scrollParent.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="group flex-shrink-0 cursor-pointer w-[140px] sm:w-[160px] flex flex-col gap-2"
                    >
                      <div className="w-full aspect-[2/3] rounded-xl overflow-hidden relative border border-white/10 group-hover:border-[#D4AF37]/50 shadow-lg shadow-black/50 transition-all duration-300">
                        <img 
                          src={item.poster} 
                          alt={item.title} 
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/0 to-transparent flex flex-col justify-end p-3 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                          <button className="w-8 h-8 rounded-full bg-[#D4AF37] text-black flex items-center justify-center self-end backdrop-blur-md shadow-[0_4px_12px_rgba(212,175,55,0.5)] transform translate-y-2 group-hover:translate-y-0 transition-all">
                            <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                          </button>
                        </div>
                      </div>
                      <h4 className="text-sm font-semibold text-white/90 group-hover:text-[#D4AF37] transition-colors line-clamp-2 leading-tight">
                        {item.title}
                      </h4>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Sidebar */}
        <div className="w-full lg:w-[280px] p-4 md:p-6 lg:pl-3 flex flex-col gap-4 lg:overflow-y-auto lg:h-full border-t lg:border-t-0 lg:border-l border-white/5 shrink-0 bg-[#050505]/50 flex-none relative custom-scrollbar">
          
          {totalEpisodes > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between sticky top-0 bg-[#050505]/90 backdrop-blur-sm z-10 py-1">
                <h3 className="text-sm font-bold uppercase tracking-widest text-[#D4AF37]">Episodes ({totalEpisodes})</h3>
              </div>
              <div className="grid grid-cols-5 md:grid-cols-8 lg:grid-cols-5 gap-2">
                {Array.from({ length: totalEpisodes }).map((_, i) => {
                  const ep = i + 1;
                  const isCurrent = currentEpisode === ep;
                  return (
                    <button
                      key={ep}
                      onClick={() => {
                        fetchVideoForEpisode(ep, baseUrl);
                        const scrollParent = document.querySelector('.lg\\:overflow-y-auto');
                        if (scrollParent) scrollParent.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`h-10 rounded-lg flex items-center justify-center text-xs font-semibold transition-all border ${
                        isCurrent 
                          ? 'bg-[#D4AF37] text-black border-[#D4AF37] shadow-[0_0_10px_rgba(212,175,55,0.3)]' 
                          : 'bg-white/5 text-neutral-400 border-white/5 hover:bg-white/10 hover:text-white hover:border-white/20'
                      }`}
                    >
                      {ep}
                    </button>
                  );
                })}
              </div>
              <div className="w-full h-px bg-white/5 my-2"></div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-widest text-neutral-500">Instructions</h3>
          </div>
          
          <div className="flex-1 flex flex-col gap-3">
            <div className="bg-white/10 rounded-xl p-4 flex flex-col gap-2 border border-[#D4AF37]/30 text-sm">
               <span className="font-bold text-white">How to use:</span>
               <p className="text-white/60 text-xs leading-relaxed">
                 1. Go to dracinema and find your desired drama.<br/>
                 2. Copy the URL from the browser.<br/>
                 3. Paste it in the input field on the left.<br/>
                 4. Click Load to extract the premium stream.
               </p>
            </div>
            
            <div className="bg-white/5 rounded-xl p-4 flex flex-col gap-2 border border-white/5 text-sm">
               <span className="font-bold text-white/80">Features</span>
               <p className="text-white/40 text-[11px] leading-relaxed">
                 - No Ads or Popups<br/>
                 - Multiple Resolutions (1080p, 720p, 480p)<br/>
                 - Extremely fast proxy streaming
               </p>
            </div>
          </div>
        </div>

      </div>

      {/* Bottom Status Bar */}
      <footer className="h-8 px-6 md:px-8 flex items-center justify-between border-t border-white/5 bg-black shrink-0 hidden sm:flex">
        <div className="flex items-center gap-4 text-[10px] text-white/40 font-mono tracking-tighter">
          <span>SERVER 01: STABLE</span>
          <span>DIRECT STREAM: ACTIVE</span>
          <span>DRACINEMA CDN CONNECTED</span>
        </div>
        <div className="text-[10px] text-white/40 tracking-wider">
          &copy; 2024 REALSFB GLOBAL ENTERTAINMENT
        </div>
      </footer>
    </div>
  );
}
