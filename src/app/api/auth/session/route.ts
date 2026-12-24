import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/security/auth';

export async function GET(request: NextRequest) {
  try {
    const user = await getSession(request);
    return NextResponse.json({
      success: true,
      user,
      isDevEnvironment: process.env.NODE_ENV !== 'production',
    });
  } catch {
    return NextResponse.json({ success: true, user: null });
  }
}

