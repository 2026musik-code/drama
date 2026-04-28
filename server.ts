import express from 'express';
import { createServer as createViteServer } from 'vite';
import https from 'https';
import path from 'path';

async function startServer() {
  const app = express();
  const PORT = 3000;

  // API to fetch the video URLs from dracinema
  app.get('/api/urls', async (req, res) => {
    const { videoPath } = req.query; // e.g. /play/saat-bertemu-lagi-dx_42000008365/1
    if (!videoPath || typeof videoPath !== 'string') {
      return res.status(400).json({ error: 'videoPath is required (e.g. /play/saat-bertemu-lagi-dx_42000008365/1)' });
    }

    // append ?_rsc=... if not present
    const isRsc = videoPath.includes('?');
    const finalPath = isRsc ? videoPath : `${videoPath}?_rsc=yy2y4`;

    const options = {
      hostname: 'www.dracinema.com',
      port: 443,
      path: finalPath,
      method: 'GET',
      headers: {
        'rsc': '1',
        'Cookie': 'cf_clearance=XVwNX91puD8gEoDoGkToWSPDFFKonWm9yrDxg8Y2o58-1777197610-1.2.1.1-G18qRFqId8YuQeGPvwuFvP._CS3COGqgGRnxiHuT9S_7ODoJfe27.XiPg4L5AjgWmMSJuw5asM6WK4GOgtnE7f2HyT6qQFJKGNlFwh1buGvmFQBdEAO3bUIgil9Hebe_PLkK2fbFy0F1XIfHGSRr_Au3QTTVblhciKjZVHG3WCnvAXnbsT1cQIyQwuGLlpXjfCRb0luiY1Sxd5wbPAPa.ym6v75iJ3IH7blj16df6D.iaZvpyIQQZPWNjUJG_Tu0SEdXm5vPhkzpkQbUHWRj4nquRLr.sWoP3x.Jbfxt7qq8g1pX2VSVWEguGnx7k1fuQ.QIJmBNw4U5Zfc_CtsMSA',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36',
        'Referer': 'https://www.dracinema.com/'
      }
    };

    const request = https.request(options, (dracinemaRes) => {
      let data = '';
      dracinemaRes.on('data', d => { data += d; });
      dracinemaRes.on('end', () => {
        const videoArrayRegex = /"videoUrls":(\[.*?\])/g;
        let urls: string[] = [];
        let m;
        while ((m = videoArrayRegex.exec(data)) !== null) {
          try {
             // RSC payload uses native JSON inside their string, no trailing backslash for JSON double quotes if not strictly stringified recursively.
             // Just in case, replace escaped quotes.
             const parsed = JSON.parse(m[1].replace(/\\"/g, '"'));
             parsed.forEach((v: any) => {
                 let u = v.url;
                 if (u.startsWith('https%3A')) {
                     u = decodeURIComponent(u);
                 }
                 u += (u.includes('?') ? '&' : '?') + `quality=${v.quality}`;
                 urls.push(u);
             });
          } catch(e) {}
        }
        
        const totalEpsMatch = data.match(/"totalEps\\?":(\d+)/) || data.match(/"totalEps":\s*(\d+)/);
        const totalEps = totalEpsMatch ? parseInt(totalEpsMatch[1], 10) : null;
        
        // Remove duplicates and sort by quality
        const uniqueUrls = [...new Set(urls)].map((url: string) => url.replace(/\\u0026/g, '&'));
        res.json({ urls: uniqueUrls, totalEps });
      });
    });

    request.on('error', error => {
      console.error(error);
      res.status(500).json({ error: error.message });
    });

    request.end();
  });

  // Home API to fetch real categories and movies
  app.get('/api/home', async (req, res) => {
    const options = {
      hostname: 'www.dracinema.com',
      port: 443,
      path: '/?_rsc=yy2y4',
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'rsc': '1'
      }
    };

    const request = https.request(options, (dracinemaRes) => {
      let data = '';
      dracinemaRes.on('data', d => { data += d; });
      dracinemaRes.on('end', () => {
        const items: any[] = [];
        const seen = new Set();
        
        function add(id: string, title: string, coverUrl: string) {
          if (!seen.has(id)) {
            seen.add(id);
            // clean up Meiblu url if present
            if (coverUrl.includes('mebilu.com/images?url=')) {
                let parts = coverUrl.split('url=');
                if (parts.length > 1) {
                   coverUrl = decodeURIComponent(parts[1].split('&')[0]);
                }
            }
            
            const slug = title.toString().toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
            items.push({
              title: title,
              url: `https://www.dracinema.com/play/${slug}-${id}/1`,
              poster: coverUrl
            });
          }
        }

        // Format 1: "movieId":"dx_12345","title":"...","cover":"url"
        const movieRegex = /"movieId":"([^"]+)","title":"([^"]+)","cover":"([^"]+)"/g;
        let m;
        while ((m = movieRegex.exec(data)) !== null) {
          add(m[1], m[2], m[3]);
        }
        
        // Format 2: "bookId":"xxx","bookName":"xxx"... "coverUrl"|POSTER: "xxx"
        const bookRegex = /"bookId":"(\d+)".*?"(?:bookName|title)":"([^"]+)".*?"(?:coverUrl|posterUrl)":"([^"]+)"/g;
        while ((m = bookRegex.exec(data)) !== null) {
          add(`dx_${m[1]}`, m[2], m[3]);
        }
        
        // Format 3: specific HTML struct if nothing found
        if (items.length === 0) {
          const titleMatches = [...data.matchAll(/text-center\\?","children\\?":"([^"]+)"/g)];
          const urlMatches = [...data.matchAll(/href\\?="(\/play\/[^"]+)"/g)];
          const posterMatches = [...data.matchAll(/imageSrcSet\\?="([^" ]+)[^"]+"/g)];
          
          for (let i = 0; i < Math.min(urlMatches.length, 24); i++) {
            if (urlMatches[i] && titleMatches[i] && posterMatches[i]) {
              let url = urlMatches[i][1].replace(/\\/g, '');
              let title = titleMatches[i][1].replace(/\\/g, '');
              let poster = posterMatches[i][1].replace(/\\/g, '');
              
              if (!seen.has(url)) {
                seen.add(url);
                if (poster.includes('mebilu.com/images?url=')) {
                    poster = decodeURIComponent(poster.replace('https://core.mebilu.com/images?url=', '').split('&')[0]);
                }
                items.push({
                  title: title.replace(/\\"/g, '"'),
                  url: `https://www.dracinema.com${url}`,
                  poster: poster
                });
              }
            }
          }
        }

        // Group into categories
        const categories = [
          {
            title: "Populer Saat Ini",
            items: items.slice(0, 8)
          },
          {
             title: "Terbaru",
             items: items.slice(8, 16)
          },
          {
             title: "Rekomendasi",
             items: items.slice(16, 24)
          }
        ].filter(c => c.items.length > 0);

        res.json({ categories });
      });
    });

    request.on('error', error => {
      console.error(error);
      res.status(500).json({ error: error.message });
    });

    request.end();
  });

  // Video proxy to avoid CORS/Referer issues
  app.get('/api/proxy', (req, res) => {
    const videoUrl = req.query.url;
    if (!videoUrl || typeof videoUrl !== 'string') {
      return res.status(400).send('URL is required');
    }

    const { hostname, pathname, search } = new URL(videoUrl);
    
    // Copy necessary request headers from original request if any (like Range for video streaming)
    const reqHeaders = {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36',
      'Referer': 'https://www.dracinema.com/',
      'Accept': '*/*'
    };
    if (req.headers.range) {
      reqHeaders['Range'] = req.headers.range;
    }

    const options = {
      hostname,
      port: 443,
      path: `${pathname}${search}`,
      method: 'GET',
      headers: reqHeaders,
      rejectUnauthorized: false
    };

    const proxyReq = https.request(options, proxyRes => {
      res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', err => {
      console.error('Proxy error:', err);
      if (!res.headersSent) {
        res.status(500).send('Proxy error');
      }
    });

    proxyReq.end();
  });

  // HLS to MP4 conversion route via Server download (Used if CDN doesn't block backend)
  app.get('/api/download-ts', (req, res) => {
    const videoUrl = req.query.url;
    if (!videoUrl || typeof videoUrl !== 'string') {
      return res.status(400).send('URL is required');
    }

    const { spawn } = require('child_process');
    const path = require('path');
    const fs = require('fs');
    const crypto = require('crypto');

    const tempFileName = `dl_${crypto.randomBytes(8).toString('hex')}.mp4`;
    const tempFilePath = path.join('/tmp', tempFileName);

    // Pass through local proxy to inject headers like Referer effortlessly
    const loopbackUrl = `http://127.0.0.1:3000/api/proxy?url=${encodeURIComponent(videoUrl)}`;

    // Call ffmpeg to convert hls to mp4
    const ffmpeg = spawn('ffmpeg', [
      '-i', loopbackUrl,
      '-c', 'copy',
      '-bsf:a', 'aac_adtstoasc',
      '-y', 
      tempFilePath
    ]);

    ffmpeg.on('close', (code) => {
      if (code === 0 && fs.existsSync(tempFilePath)) {
        res.download(tempFilePath, 'Episode.mp4', (err) => {
          if (err) {
            console.error('Download error:', err);
          }
          fs.unlink(tempFilePath, () => {});
        });
      } else {
        if (!res.headersSent) {
          res.status(500).send('Video conversion failed');
        }
      }
    });

    req.on('close', () => {
      if (!res.writableEnded) {
        ffmpeg.kill('SIGTERM');
        if (fs.existsSync(tempFilePath)) {
           fs.unlink(tempFilePath, () => {});
        }
      }
    });
  });

  const multer = require('multer');
  const upload = multer({ dest: '/tmp/' });

  // Convert uploaded TS file to MP4
  app.post('/api/convert', upload.single('video'), (req, res) => {
    if (!req.file) {
      return res.status(400).send('No file uploaded.');
    }

    const { spawn } = require('child_process');
    const path = require('path');
    const fs = require('fs');
    const crypto = require('crypto');

    const tempFileName = `out_${crypto.randomBytes(8).toString('hex')}.mp4`;
    const tempFilePath = path.join('/tmp', tempFileName);
    const inputPath = req.file.path;

    const ffmpeg = spawn('ffmpeg', [
      '-i', inputPath,
      '-c', 'copy',
      '-bsf:a', 'aac_adtstoasc',
      '-y',
      tempFilePath
    ]);

    ffmpeg.on('close', (code) => {
      if (code === 0 && fs.existsSync(tempFilePath)) {
        res.download(tempFilePath, 'Episode.mp4', (err) => {
          if (err) console.error('Download error:', err);
          fs.unlink(inputPath, () => {});
          fs.unlink(tempFilePath, () => {});
        });
      } else {
        if (!res.headersSent) {
          res.status(500).send('Video conversion failed');
        }
        fs.unlink(inputPath, () => {});
        if (fs.existsSync(tempFilePath)) fs.unlink(tempFilePath, () => {});
      }
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
