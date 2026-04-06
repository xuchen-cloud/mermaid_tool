import type {
  AiArtifactVersion,
  AiConversationDetail,
  AiConversationMessage,
  AiConversationSummary,
  AiRun,
  AttachAiMessageInputSourcesPayload,
  AppendAiMessagePayload,
  ArchiveAiConversationPayload,
  CancelAiRunPayload,
  CreateAiConversationPayload,
  DeleteAiAttachmentPayload,
  FinalizeAiArtifactPayload,
  GetAiConversationPayload,
  ListAiConversationsPayload,
  ListAiVersionsPayload,
  RenameAiConversationPayload,
  RestoreAiVersionPayload,
  RestoreAiVersionResult,
  SetActiveAiConversationPayload,
  StartAiRunPayload
} from "@/types/workbench";
import { getDesktopApi } from "@/services/desktopApi";

export async function listAiConversations(
  payload: ListAiConversationsPayload
): Promise<AiConversationSummary[]> {
  const api = getDesktopApi(["listAiConversations"]);
  return api.listAiConversations(payload);
}

export async function createAiConversation(
  payload: CreateAiConversationPayload
): Promise<AiConversationSummary> {
  const api = getDesktopApi(["createAiConversation"]);
  return api.createAiConversation(payload);
}

export async function setAiConversationActive(
  payload: SetActiveAiConversationPayload
): Promise<AiConversationSummary> {
  const api = getDesktopApi(["setAiConversationActive"]);
  return api.setAiConversationActive(payload);
}

export async function renameAiConversation(
  payload: RenameAiConversationPayload
): Promise<AiConversationSummary> {
  const api = getDesktopApi(["renameAiConversation"]);
  return api.renameAiConversation(payload);
}

export async function archiveAiConversation(
  payload: ArchiveAiConversationPayload
): Promise<AiConversationSummary> {
  const api = getDesktopApi(["archiveAiConversation"]);
  return api.archiveAiConversation(payload);
}

export async function getAiConversation(
  payload: GetAiConversationPayload
): Promise<AiConversationDetail> {
  const api = getDesktopApi(["getAiConversation"]);
  return api.getAiConversation(payload);
}

export async function appendAiMessage(
  payload: AppendAiMessagePayload
): Promise<AiConversationMessage> {
  const api = getDesktopApi(["appendAiMessage"]);
  return api.appendAiMessage(payload);
}

export async function attachAiMessageInputSources(
  payload: AttachAiMessageInputSourcesPayload
): Promise<AiConversationMessage> {
  const api = getDesktopApi(["attachAiMessageInputSources"]);
  return api.attachAiMessageInputSources(payload);
}

export async function startAiRun(payload: StartAiRunPayload): Promise<AiRun> {
  const api = getDesktopApi(["startAiRun"]);
  return api.startAiRun(payload);
}

export async function cancelAiRun(payload: CancelAiRunPayload) {
  const api = getDesktopApi(["cancelAiRun"]);
  return api.cancelAiRun(payload);
}

export async function finalizeAiArtifact(
  payload: FinalizeAiArtifactPayload
): Promise<AiArtifactVersion> {
  const api = getDesktopApi(["finalizeAiArtifact"]);
  return api.finalizeAiArtifact(payload);
}

export async function listAiVersions(
  payload: ListAiVersionsPayload
): Promise<AiArtifactVersion[]> {
  const api = getDesktopApi(["listAiVersions"]);
  return api.listAiVersions(payload);
}

export async function restoreAiVersion(
  payload: RestoreAiVersionPayload
): Promise<RestoreAiVersionResult> {
  const api = getDesktopApi(["restoreAiVersion"]);
  return api.restoreAiVersion(payload);
}

export async function deleteAiAttachment(payload: DeleteAiAttachmentPayload) {
  const api = getDesktopApi(["deleteAiAttachment"]);
  return api.deleteAiAttachment(payload);
}
