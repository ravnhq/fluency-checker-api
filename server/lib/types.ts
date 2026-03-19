export interface SessionUser {
  id: string
  email: string
  name: string
  avatarUrl: string | null
}

export interface HonoEnv {
  Variables: { user: SessionUser }
}
