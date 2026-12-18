import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

interface AppsScriptUploadResponse {
  id?: string;
  webViewLink?: string;
  webContentLink?: string;
  success?: boolean;
  error?: string;
}

export async function POST(req: NextRequest) {
  try {
    // 1. Verify required environment variables
    const appsScriptUrl = process.env.APPS_SCRIPT_UPLOAD_URL;
    const appsScriptSecret = process.env.APPS_SCRIPT_UPLOAD_SECRET;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!appsScriptUrl) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Konfigurasi Apps Script belum lengkap di server. Periksa APPS_SCRIPT_UPLOAD_URL.',
        },
        { status: 500 }
      );
    }

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Konfigurasi Supabase belum lengkap di server. Periksa NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.',
        },
        { status: 500 }
      );
    }

    // 2. Parse incoming FormData
    const formData = await req.formData();
    const photo = formData.get('photo') as File | null;
    const guestId = (formData.get('guest_id') as string | null) || 'anonymous_guest';

    if (!photo || !(photo instanceof Blob)) {
      return NextResponse.json(
        {
          success: false,
          error: 'File foto tidak ditemukan atau format tidak valid pada FormData.',
        },
        { status: 400 }
      );
    }

    // 3. Convert File / Blob to Base64 payload for Apps Script
    const arrayBuffer = await photo.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    const mimeType = photo.type || 'image/jpeg';

    const safeGuestId = guestId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `disposable_${safeGuestId}_${Date.now()}.jpg`;

    // 4. Send JSON POST to Google Apps Script Web App
    const appsScriptResponse = await fetch(appsScriptUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: appsScriptSecret,
        base64,
        mimeType,
        fileName,
      }),
    });

    const responseText = await appsScriptResponse.text();
    let appsScriptData: AppsScriptUploadResponse;

    try {
      appsScriptData = JSON.parse(responseText) as AppsScriptUploadResponse;
    } catch {
      throw new Error(
        `Response Apps Script tidak valid (HTTP ${appsScriptResponse.status}): ${responseText.slice(0, 200)}`
      );
    }

    if (!appsScriptResponse.ok || appsScriptData.error || appsScriptData.success === false) {
      throw new Error(
        appsScriptData.error ||
          `Gagal mengunggah foto via Apps Script (HTTP ${appsScriptResponse.status})`
      );
    }

    const { id: fileId, webViewLink: rawWebViewLink, webContentLink } = appsScriptData;

    if (!fileId) {
      throw new Error('Gagal mendapatkan id file dari response Apps Script');
    }

    const webViewLink =
      rawWebViewLink ||
      webContentLink ||
      `https://drive.google.com/file/d/${fileId}/view?usp=sharing`;

    // 5. Insert record into Supabase 'disposable_photos' table
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: dbData, error: dbError } = await supabase
      .from('disposable_photos')
      .insert({
        guest_id: guestId,
        photo_url: webViewLink,
        drive_file_id: fileId,
      })
      .select()
      .single();

    if (dbError) {
      console.error('Supabase insert error:', dbError);
      return NextResponse.json(
        {
          success: false,
          error: 'Foto tersimpan di Google Drive namun gagal dicatat di database Supabase.',
          details: dbError.message,
          data: {
            driveFileId: fileId,
            webViewLink,
            webContentLink,
          },
        },
        { status: 500 }
      );
    }

    // 6. Return success response
    return NextResponse.json(
      {
        success: true,
        message: 'Foto berhasil diunggah ke Google Drive dan disimpan ke Supabase!',
        data: {
          id: dbData.id,
          guest_id: guestId,
          webViewLink,
          webContentLink,
          driveFileId: fileId,
          created_at: dbData.created_at,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error('API Error /api/upload-drive:', error);
    const message = error instanceof Error ? error.message : 'Terjadi kesalahan internal server';
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
