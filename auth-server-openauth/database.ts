import postgres from 'postgres';
import fs from 'fs';
import path from 'path';

export interface UserRecord {
  userId: string;
  email: string;
  passwordHash: string;
}

export interface AuthCodeData {
  userId: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  clientId: string;
  redirectUri: string;
}

export interface SteamLoginRequest extends Omit<AuthCodeData, 'userId'> {
  state: string;
}

const LOGIN_EXPIRY_MS = 10 * 60 * 1000;

export interface PasswordResetToken {
  token: string;
  userId: string;
  email: string;
  expiresAt: Date;
  used: boolean;
}

interface JsonStorage {
  users: UserRecord[];
  codes: { code: string; data: AuthCodeData; expiresAt: number }[];
  resetTokens: { token: string; userId: string; email: string; expiresAt: number; used: boolean }[];
}

class DatabaseService {
  private sql: postgres.Sql | null = null;
  private jsonFilePath = path.join(process.cwd(), 'users.json');
  private memoryCodes = new Map<string, { data: AuthCodeData; expiresAt: number }>();
  private steamRequests = new Map<string, { browserKey: string; data: SteamLoginRequest; expiresAt: number }>();
  private isProduction = false;

  async init() {
    const databaseUrl = process.env.DATABASE_URL;
    
    if (databaseUrl) {
      console.log('[Database] Using PostgreSQL (production)');
      this.sql = postgres(databaseUrl);
      this.isProduction = true;
      await this.createTables();
    } else {
      console.log('[Database] Using JSON file storage (development)');
      this.isProduction = false;
      this.initJsonStorage();
    }
  }

  private initJsonStorage() {
    // Only create/use JSON file in development mode
    if (!fs.existsSync(this.jsonFilePath)) {
      const initialData: JsonStorage = { users: [], codes: [], resetTokens: [] };
      fs.writeFileSync(this.jsonFilePath, JSON.stringify(initialData, null, 2));
      console.log('[Database] Created users.json file for development');
    } else {
      console.log('[Database] Found existing users.json file');
    }
  }

  private readJsonStorage(): JsonStorage {
    try {
      const data = fs.readFileSync(this.jsonFilePath, 'utf8');
      const parsed = JSON.parse(data);
      // Ensure resetTokens array exists for backward compatibility
      if (!parsed.resetTokens) {
        parsed.resetTokens = [];
      }
      return parsed;
    } catch (error) {
      console.warn('[Database] Failed to read users.json, creating new file');
      const initialData: JsonStorage = { users: [], codes: [], resetTokens: [] };
      this.writeJsonStorage(initialData);
      return initialData;
    }
  }

  private writeJsonStorage(data: JsonStorage) {
    fs.writeFileSync(this.jsonFilePath, JSON.stringify(data, null, 2));
  }

  private async createTables() {
    if (!this.sql) return;
    
    await this.sql`
      CREATE TABLE IF NOT EXISTS users (
        user_id VARCHAR(36) PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `;

    await this.sql`
      CREATE TABLE IF NOT EXISTS auth_codes (
        code VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        code_challenge TEXT NOT NULL,
        code_challenge_method VARCHAR(10) NOT NULL,
        client_id VARCHAR(255) NOT NULL,
        redirect_uri TEXT NOT NULL,
        expires_at TIMESTAMP DEFAULT (CURRENT_TIMESTAMP + INTERVAL '10 minutes')
      )
    `;

    await this.sql`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token VARCHAR(64) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL REFERENCES users(user_id),
        email VARCHAR(255) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT FALSE
      )
    `;

    await this.sql`
      CREATE TABLE IF NOT EXISTS steam_login_requests (
        request_id VARCHAR(64) PRIMARY KEY,
        browser_key VARCHAR(64) NOT NULL,
        request_data JSONB NOT NULL,
        expires_at TIMESTAMP NOT NULL
      )
    `;

    // Clean up expired codes and tokens
    await this.sql`DELETE FROM auth_codes WHERE expires_at < CURRENT_TIMESTAMP`;
    await this.sql`DELETE FROM password_reset_tokens WHERE expires_at < CURRENT_TIMESTAMP`;
    await this.sql`DELETE FROM steam_login_requests WHERE expires_at < CURRENT_TIMESTAMP`;
  }

  // User operations
  async createUser(user: UserRecord): Promise<boolean> {
    if (this.isProduction && this.sql) {
      // Production: Use PostgreSQL
      try {
        await this.sql`
          INSERT INTO users (user_id, email, password_hash)
          VALUES (${user.userId}, ${user.email}, ${user.passwordHash})
        `;
        return true;
      } catch (error: any) {
        if (error.code === '23505') { // Unique constraint violation
          return false;
        }
        throw error;
      }
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      if (storage.users.find(u => u.email === user.email)) {
        return false; // Email already exists
      }
      storage.users.push(user);
      this.writeJsonStorage(storage);
      return true;
    }
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    if (this.isProduction && this.sql) {
      // Production: Use PostgreSQL
      const result = await this.sql`
        SELECT user_id, email, password_hash 
        FROM users 
        WHERE email = ${email}
      `;
      return result[0] ? {
        userId: result[0].user_id,
        email: result[0].email,
        passwordHash: result[0].password_hash
      } : null;
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      return storage.users.find(u => u.email === email) || null;
    }
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    if (this.isProduction && this.sql) {
      // Production: Use PostgreSQL
      const result = await this.sql`
        SELECT user_id, email, password_hash 
        FROM users 
        WHERE user_id = ${userId}
      `;
      return result[0] ? {
        userId: result[0].user_id,
        email: result[0].email,
        passwordHash: result[0].password_hash
      } : null;
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      return storage.users.find(u => u.userId === userId) || null;
    }
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<boolean> {
    if (this.isProduction && this.sql) {
      // Production: Use PostgreSQL
      const result = await this.sql`
        UPDATE users 
        SET password_hash = ${passwordHash}
        WHERE user_id = ${userId}
      `;
      return result.count > 0;
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      const userIndex = storage.users.findIndex(u => u.userId === userId);
      if (userIndex !== -1) {
        storage.users[userIndex].passwordHash = passwordHash;
        this.writeJsonStorage(storage);
        return true;
      }
      return false;
    }
  }

  // Auth code operations
  async storeAuthCode(code: string, data: AuthCodeData): Promise<void> {
    if (this.isProduction && this.sql) {
      await this.sql`
        INSERT INTO auth_codes (code, user_id, code_challenge, code_challenge_method, client_id, redirect_uri)
        VALUES (${code}, ${data.userId}, ${data.codeChallenge}, ${data.codeChallengeMethod}, ${data.clientId}, ${data.redirectUri})
      `;
    } else {
      for (const [key, row] of this.memoryCodes) {
        if (row.expiresAt <= Date.now()) this.memoryCodes.delete(key);
      }
      this.memoryCodes.set(code, { data, expiresAt: Date.now() + LOGIN_EXPIRY_MS });
    }
  }

  async getAuthCode(code: string): Promise<AuthCodeData | null> {
    if (this.isProduction && this.sql) {
      const result = await this.sql`
        SELECT user_id, code_challenge, code_challenge_method, client_id, redirect_uri
        FROM auth_codes 
        WHERE code = ${code} AND expires_at > CURRENT_TIMESTAMP
      `;
      return result[0] ? {
        userId: result[0].user_id,
        codeChallenge: result[0].code_challenge,
        codeChallengeMethod: result[0].code_challenge_method,
        clientId: result[0].client_id,
        redirectUri: result[0].redirect_uri
      } : null;
    } else {
      const row = this.memoryCodes.get(code);
      return row && row.expiresAt > Date.now() ? row.data : null;
    }
  }

  async consumeAuthCode(code: string): Promise<boolean> {
    if (this.isProduction && this.sql) {
      const deleted = await this.sql`DELETE FROM auth_codes WHERE code = ${code} AND expires_at > CURRENT_TIMESTAMP`;
      return deleted.count === 1;
    }
    const row = this.memoryCodes.get(code);
    this.memoryCodes.delete(code);
    return Boolean(row && row.expiresAt > Date.now());
  }

  async storeSteamLogin(requestId: string, browserKey: string, data: SteamLoginRequest) {
    const expiresAt = Date.now() + LOGIN_EXPIRY_MS;
    if (this.sql) {
      await this.sql`DELETE FROM steam_login_requests WHERE expires_at <= CURRENT_TIMESTAMP`;
      await this.sql`
        INSERT INTO steam_login_requests (request_id, browser_key, request_data, expires_at)
        VALUES (${requestId}, ${browserKey}, ${JSON.stringify(data)}::jsonb, ${new Date(expiresAt)})
      `;
      return;
    }
    for (const [key, row] of this.steamRequests) {
      if (row.expiresAt <= Date.now()) this.steamRequests.delete(key);
    }
    this.steamRequests.set(requestId, { browserKey, data, expiresAt });
  }

  async consumeSteamLogin(requestId: string, browserKey: string): Promise<SteamLoginRequest | null> {
    if (this.sql) {
      const [row] = await this.sql`
        DELETE FROM steam_login_requests
        WHERE request_id = ${requestId} AND browser_key = ${browserKey} AND expires_at > CURRENT_TIMESTAMP
        RETURNING request_data
      `;
      return (row?.request_data as SteamLoginRequest | undefined) ?? null;
    }
    const row = this.steamRequests.get(requestId);
    if (!row || row.browserKey !== browserKey || row.expiresAt <= Date.now()) return null;
    this.steamRequests.delete(requestId);
    return row.data;
  }

  // Password reset token operations
  async storePasswordResetToken(token: string, userId: string, email: string, expiresAt: Date): Promise<void> {
    if (this.isProduction && this.sql) {
      // First, invalidate any existing tokens for this user
      await this.sql`UPDATE password_reset_tokens SET used = TRUE WHERE user_id = ${userId} AND used = FALSE`;
      
      await this.sql`
        INSERT INTO password_reset_tokens (token, user_id, email, expires_at, used)
        VALUES (${token}, ${userId}, ${email}, ${expiresAt}, FALSE)
      `;
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      // Mark existing tokens for this user as used
      storage.resetTokens = storage.resetTokens.map(t => 
        t.userId === userId ? { ...t, used: true } : t
      );
      storage.resetTokens.push({
        token,
        userId,
        email,
        expiresAt: expiresAt.getTime(),
        used: false
      });
      this.writeJsonStorage(storage);
    }
    console.info(`[Database] Stored password reset token for user ${userId}`);
  }

  async getPasswordResetToken(token: string): Promise<PasswordResetToken | null> {
    if (this.isProduction && this.sql) {
      const result = await this.sql`
        SELECT token, user_id, email, expires_at, used
        FROM password_reset_tokens
        WHERE token = ${token}
      `;
      if (!result[0]) return null;
      return {
        token: result[0].token,
        userId: result[0].user_id,
        email: result[0].email,
        expiresAt: new Date(result[0].expires_at),
        used: result[0].used
      };
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      const found = storage.resetTokens.find(t => t.token === token);
      if (!found) return null;
      return {
        token: found.token,
        userId: found.userId,
        email: found.email,
        expiresAt: new Date(found.expiresAt),
        used: found.used
      };
    }
  }

  async markPasswordResetTokenUsed(token: string): Promise<boolean> {
    if (this.isProduction && this.sql) {
      const result = await this.sql`
        UPDATE password_reset_tokens
        SET used = TRUE
        WHERE token = ${token} AND used = FALSE
      `;
      return result.count > 0;
    } else {
      // Development: Use JSON file
      const storage = this.readJsonStorage();
      const tokenIndex = storage.resetTokens.findIndex(t => t.token === token && !t.used);
      if (tokenIndex !== -1) {
        storage.resetTokens[tokenIndex].used = true;
        this.writeJsonStorage(storage);
        return true;
      }
      return false;
    }
  }

  async cleanupExpiredResetTokens(): Promise<void> {
    const now = new Date();
    if (this.isProduction && this.sql) {
      await this.sql`DELETE FROM password_reset_tokens WHERE expires_at < ${now}`;
    } else {
      const storage = this.readJsonStorage();
      storage.resetTokens = storage.resetTokens.filter(t => t.expiresAt > now.getTime());
      this.writeJsonStorage(storage);
    }
  }
}

export const db = new DatabaseService();
