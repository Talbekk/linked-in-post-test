import express from 'express';
import session from 'express-session';
import fetch from 'node-fetch';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config({ path: './.env' })
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── CONFIG ─────────────────────────────────────────────────────────────────
// Fill these in once you've set up your LinkedIn Developer App
const CONFIG = {
  clientId:     process.env.LINKEDIN_CLIENT_ID     || 'YOUR_CLIENT_ID',
  clientSecret: process.env.LINKEDIN_CLIENT_SECRET || 'YOUR_CLIENT_SECRET',
  redirectUri:  process.env.LINKEDIN_REDIRECT_URI  || 'http://localhost:3000/auth/linkedin/callback',
  scopes:       ['openid', 'profile', 'w_member_social'],
};

app.use(session({
  secret: process.env.SESSION_SECRET || 'linkedin-tester-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 },
}));

// ─── AUTH ROUTES ─────────────────────────────────────────────────────────────

// Step 1: Kick off OAuth — redirect user to LinkedIn
app.get('/auth/linkedin', (req, res) => {
  const state = Math.random().toString(36).substring(2);
  req.session.oauthState = state;

  const params = new URLSearchParams({
    response_type: 'code',
    client_id:     CONFIG.clientId,
    redirect_uri:  CONFIG.redirectUri,
    state,
    scope:         CONFIG.scopes.join(' '),
  });

  res.redirect(`https://www.linkedin.com/oauth/v2/authorization?${params}`);
});

// Step 2: LinkedIn redirects back here with an auth code
app.get('/auth/linkedin/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;

  if (error) {
    return res.redirect(`/?error=${encodeURIComponent(error_description || error)}`);
  }

  if (state !== req.session.oauthState) {
    return res.redirect('/?error=Invalid+state+parameter');
  }

  try {
    // Exchange code for access token
    const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type:    'authorization_code',
        code,
        redirect_uri:  CONFIG.redirectUri,
        client_id:     CONFIG.clientId,
        client_secret: CONFIG.clientSecret,
      }),
    });

    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || !tokenData.access_token) {
      console.error('Token exchange failed:', tokenData);
      return res.redirect(`/?error=${encodeURIComponent(tokenData.error_description || 'Token exchange failed')}`);
    }

    // Fetch the user's Person URN via OpenID Connect userinfo endpoint
    const userinfoRes = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const userinfo = await userinfoRes.json();

    // Store in session
    req.session.linkedin = {
      accessToken: tokenData.access_token,
      userId:      userinfo.sub,
      name:        userinfo.name || userinfo.given_name || 'LinkedIn User',
      picture:     userinfo.picture || null,
    };

    res.redirect('/?authenticated=true');
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.redirect(`/?error=${encodeURIComponent(err.message)}`);
  }
});

// Step 3: Logout
app.post('/auth/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

// ─── API ROUTES ──────────────────────────────────────────────────────────────

// Return current auth status to the frontend
app.get('/api/me', (req, res) => {
  if (req.session.linkedin) {
    res.json({
      authenticated: true,
      name:    req.session.linkedin.name,
      picture: req.session.linkedin.picture,
    });
  } else {
    res.json({ authenticated: false });
  }
});

// POST a share to LinkedIn
app.post('/api/share', async (req, res) => {
  if (!req.session.linkedin) {
    return res.status(401).json({ error: 'Not authenticated. Please connect your LinkedIn account first.' });
  }

  const { text, url } = req.body;

  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Post text is required.' });
  }

  const { accessToken, userId } = req.session.linkedin;
  const hasUrl = url && url.trim();

  // Build the ugcPosts request body per the LinkedIn docs
  const postBody = {
    author: `urn:li:person:${userId}`,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': {
        shareCommentary: { text: text.trim() },
        shareMediaCategory: hasUrl ? 'ARTICLE' : 'NONE',
        ...(hasUrl && {
          media: [{
            status:      'READY',
            originalUrl: url.trim(),
          }],
        }),
      },
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
    },
  };

  try {
    const liRes = await fetch('https://api.linkedin.com/v2/ugcPosts', {
      method: 'POST',
      headers: {
        'Authorization':              `Bearer ${accessToken}`,
        'Content-Type':               'application/json',
        'X-Restli-Protocol-Version':  '2.0.0',
      },
      body: JSON.stringify(postBody),
    });

    const responseText = await liRes.text();
    let responseData = {};
    try { responseData = JSON.parse(responseText); } catch {}

    if (liRes.status === 201) {
      const postId = liRes.headers.get('x-restli-id') || responseData.id || 'unknown';
      return res.json({
        success: true,
        message: 'Post shared successfully on LinkedIn!',
        postId,
      });
    }

    // LinkedIn returned an error
    console.error('LinkedIn API error:', liRes.status, responseData);
    return res.status(liRes.status).json({
      error: responseData.message || responseData.error_description || `LinkedIn API error (${liRes.status})`,
      details: responseData,
    });

  } catch (err) {
    console.error('Share request failed:', err);
    return res.status(500).json({ error: err.message });
  }
});

// ─── START ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀  LinkedIn Tester running at http://localhost:${PORT}`);
  console.log(`\n   Set these env vars before starting:`);
  console.log(`   LINKEDIN_CLIENT_ID     = your app's client ID`);
  console.log(`   LINKEDIN_CLIENT_SECRET = your app's client secret`);
  console.log(`   LINKEDIN_REDIRECT_URI  = http://localhost:${PORT}/auth/linkedin/callback\n`);
});
