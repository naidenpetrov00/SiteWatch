import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import { paths } from "@/config/constants/paths";
import { env } from "@/config/env";

const PDF_MIME_TYPE = "application/pdf";
const HANDOFF_GRACE_MS = 60_000;
const directory = FileSystem.cacheDirectory
  ? `${FileSystem.cacheDirectory}insurance-pdfs/`
  : null;
const activeFiles = new Set<string>();
let downloadSequence = 0;

async function removePdf(uri: string) {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // The cache sweep can retry if the file is still in use.
  }
}

function schedulePdfRemoval(uri: string) {
  activeFiles.add(uri);
  setTimeout(() => {
    activeFiles.delete(uri);
    void removePdf(uri);
  }, HANDOFF_GRACE_MS);
}

export async function cleanUpInsurancePdfs() {
  if (!directory) return;
  try {
    const files = await FileSystem.readDirectoryAsync(directory);
    for (const file of files) {
      const uri = directory + file;
      if (!activeFiles.has(uri)) schedulePdfRemoval(uri);
    }
  } catch {
    // The directory may not exist yet, or the OS may have emptied the cache.
  }
}

export class InsurancePdfError extends Error {
  constructor(readonly status: number) {
    super("Could not download the policy PDF.");
  }
}

export async function shareInsurancePdf(
  siteId: string,
  policyId: string,
  accessToken: string,
  canShare: () => boolean,
) {
  if (!directory || !(await Sharing.isAvailableAsync())) {
    throw new Error("PDF sharing is unavailable on this device.");
  }

  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const uri = `${directory}policy-${Date.now()}-${++downloadSequence}.pdf`;
  activeFiles.add(uri);
  let handedOff = false;

  try {
    const result = await FileSystem.downloadAsync(
      env.API_URL + paths.insurance.document(siteId, policyId),
      uri,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (result.status !== 200) throw new InsurancePdfError(result.status);
    if (result.mimeType && result.mimeType.split(";")[0].toLowerCase() !== PDF_MIME_TYPE) {
      throw new Error("The policy document is unavailable.");
    }
    if (!canShare()) return;

    handedOff = true;
    await Sharing.shareAsync(uri, {
      dialogTitle: "Share or save policy PDF",
      mimeType: PDF_MIME_TYPE,
      UTI: "com.adobe.pdf",
    });
  } finally {
    if (handedOff) {
      // Android may resolve the chooser before the receiving app reads the URI.
      schedulePdfRemoval(uri);
    } else {
      activeFiles.delete(uri);
      await removePdf(uri);
    }
  }
}
