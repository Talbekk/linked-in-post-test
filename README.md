# LinkedIn Share Tester

A dev tool for testing the LinkedIn `POST /v2/ugcPosts` API with OAuth 2.0 authentication.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. LinkedIn Developer Portal

1. Go to https://www.linkedin.com/developers/apps and create a new app
2. Under the **Products** tab → add **"Share on LinkedIn"** and **"Sign In with LinkedIn using OpenID Connect"**
   - This grants you the `w_member_social`, `openid`, and `profile` scopes
3. Under **Auth → OAuth 2.0 Settings → Authorized redirect URLs**, add:
   ```
   http://localhost:3000/auth/linkedin/callback
   ```
4. Copy your **Client ID** and **Client Secret**

### 3. Set environment variables

```bash
export LINKEDIN_CLIENT_ID="your_client_id_here"
export LINKEDIN_CLIENT_SECRET="your_client_secret_here"
export LINKEDIN_REDIRECT_URI="http://localhost:3000/auth/linkedin/callback"
export SESSION_SECRET="any-random-string"
```

Or create a `.env` file and load it with a tool like `dotenv`.

### 4. Run the app

```bash
npm start
# or for auto-reload during development:
npm run dev
```

Open http://localhost:3000

## How it works

1. Click **Connect LinkedIn** → OAuth popup → grant permissions
2. The callback at `/auth/linkedin/callback` exchanges the code for an access token and fetches your Person URN via `/v2/userinfo`
3. Fill in your post text (and optionally a URL) and hit **Share to LinkedIn**
4. The backend POSTs to `https://api.linkedin.com/v2/ugcPosts` with your access token

## API Routes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/auth/linkedin` | Start OAuth flow |
| GET | `/auth/linkedin/callback` | OAuth callback |
| POST | `/auth/logout` | Clear session |
| GET | `/api/me` | Current auth status |
| POST | `/api/share` | Post to LinkedIn |

### POST /api/share

**Request body:**
```json
{
  "text": "Your post content",
  "url": "https://optional-link.com"
}
```

**Response (success):**
```json
{
  "success": true,
  "message": "Post shared successfully on LinkedIn!",
  "postId": "urn:li:ugcPost:..."
}
```

## Notes

- Access tokens are stored server-side in the session only — never exposed to the browser
- The app uses `shareMediaCategory: ARTICLE` when a URL is provided, otherwise `NONE`
- Rate limit: 150 requests/day per member, 100,000/day per application
