import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { config } from "@/app/config";
import { connectBentley, disconnectBentley, restoreBentleySession, type BentleySession } from "@/providers/bentley/auth";
import { listImodels, listItwins } from "@/providers/bentley/discovery";
import { getLatestCompletedExport } from "@/providers/bentley/meshExport";
import { getRealityDataLease, isCesiumRealityData, listRealityData, type RealityDataItem } from "@/providers/bentley/realityData";
import { resolveMeshLease, type AccessLease } from "@/providers/bentley/accessLease";

export type SelectedModelKind = "imodel" | "realityData";

type Props = {
  open: boolean;
  onClose(): void;
  onSelectModel(name: string, kind: SelectedModelKind, lease: AccessLease): void;
};

type Itwin = { id: string; displayName: string };
type Imodel = { id: string; name: string; iTwinId: string };

function errorMessage(reason: unknown, fallback: string): string {
  if (reason instanceof Error) return reason.message;
  if (reason && typeof reason === "object" && "message" in reason && typeof reason.message === "string") {
    return reason.message;
  }
  return fallback;
}

export function ImodelPickerDialog({ open, onClose, onSelectModel }: Props) {
  const [bentleySession, setBentleySession] = useState<BentleySession>();
  const [itwins, setItwins] = useState<Itwin[]>([]);
  const [imodels, setImodels] = useState<Imodel[]>([]);
  const [realityData, setRealityData] = useState<RealityDataItem[]>([]);
  const [itwinNext, setItwinNext] = useState<string | null>(null);
  const [imodelNext, setImodelNext] = useState<string | null>(null);
  const [realityNext, setRealityNext] = useState<string | null>(null);
  const [itwinSearch, setItwinSearch] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [openingEnv, setOpeningEnv] = useState(false);
  const [envStatus, setEnvStatus] = useState<{ severity: "success" | "error"; message: string }>();
  const [assetTab, setAssetTab] = useState<SelectedModelKind>("imodel");
  const [pickerStep, setPickerStep] = useState<"itwin" | "imodel">("itwin");
  const [loadingImodels, setLoadingImodels] = useState(false);
  const [loadingReality, setLoadingReality] = useState(false);
  const [openingModel, setOpeningModel] = useState<string>();
  const bentleyEpochRef = useRef(0);
  const selectedItwinRef = useRef<string | undefined>(undefined);
  const bentleyRestoreTriedRef = useRef(false);
  const [selectedItwin, setSelectedItwin] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imodelError, setImodelError] = useState("");
  const [realityError, setRealityError] = useState("");

  useEffect(() => {
    if (!open || bentleyRestoreTriedRef.current) return;
    bentleyRestoreTriedRef.current = true;
    void (async () => {
      setBusy(true);
      try {
        const session = await restoreBentleySession();
        if (!session) return;
        const page = await listItwins(session);
        bentleyEpochRef.current = session.epoch;
        setBentleySession(session);
        setItwins(page.data.iTwins);
        setItwinNext(page.next);
      } catch {
        // The stored sign-in is no longer usable: fall back to the Connect button.
        await disconnectBentley();
      } finally {
        setBusy(false);
      }
    })().catch(() => undefined);
  }, [open]);

  async function handleBentleyConnect(): Promise<void> {
    setBusy(true);
    setError("");
    try {
      const session = await connectBentley();
      bentleyEpochRef.current = session.epoch;
      setBentleySession(session);
      const page = await listItwins(session);
      setItwins(page.data.iTwins);
      setItwinNext(page.next);
    } catch (reason) {
      setError(errorMessage(reason, "Bentley sign-in or discovery failed."));
    } finally {
      setBusy(false);
    }
  }

  async function handleBentleyDisconnect(): Promise<void> {
    setBusy(true);
    setError("");
    setImodelError("");
    setRealityError("");
    try {
      await disconnectBentley();
      bentleyEpochRef.current += 1;
      selectedItwinRef.current = undefined;
      setBentleySession(undefined);
      setItwins([]);
      setImodels([]);
      setRealityData([]);
      setItwinNext(null);
      setImodelNext(null);
      setRealityNext(null);
      setSelectedItwin(undefined);
      setItwinSearch("");
      setAssetSearch("");
      setPickerStep("itwin");
    } finally {
      setBusy(false);
    }
  }

  async function handleItwinSelect(iTwinId: string): Promise<void> {
    if (!bentleySession) return;
    const session = bentleySession;
    selectedItwinRef.current = iTwinId;
    setSelectedItwin(iTwinId);
    setPickerStep("imodel");
    setAssetSearch("");
    setImodels([]);
    setRealityData([]);
    setImodelNext(null);
    setRealityNext(null);
    setLoadingImodels(true);
    setLoadingReality(true);
    setBusy(true);
    setError("");
    setImodelError("");
    setRealityError("");

    const [imodelsResult, realityResult] = await Promise.allSettled([
      listImodels(session, iTwinId),
      listRealityData(session, iTwinId),
    ]);

    if (bentleyEpochRef.current !== session.epoch || selectedItwinRef.current !== iTwinId) {
      return;
    }

    if (imodelsResult.status === "fulfilled") {
      setImodels(imodelsResult.value.data.iModels);
      setImodelNext(imodelsResult.value.next);
    } else {
      setImodelError(errorMessage(imodelsResult.reason, "iModels could not be loaded."));
    }

    if (realityResult.status === "fulfilled") {
      setRealityData(realityResult.value.data.realityData);
      setRealityNext(realityResult.value.next);
    } else {
      setRealityError(errorMessage(realityResult.reason, "Reality models could not be loaded."));
    }

    setLoadingImodels(false);
    setLoadingReality(false);
    setBusy(false);
  }

  async function handleNextItwins(): Promise<void> {
    const session = bentleySession;
    if (!session || !itwinNext) return;
    setBusy(true);
    setError("");
    try {
      const page = await listItwins(session, itwinNext);
      if (bentleyEpochRef.current !== session.epoch) return;
      setItwins((current) => [...current, ...page.data.iTwins]);
      setItwinNext(page.next);
    } catch (reason) {
      setError(errorMessage(reason, "More iTwins could not be loaded."));
    } finally {
      setBusy(false);
    }
  }

  async function handleNextImodels(): Promise<void> {
    const session = bentleySession;
    if (!session || !selectedItwin || !imodelNext) return;
    setBusy(true);
    setImodelError("");
    try {
      const page = await listImodels(session, selectedItwin, imodelNext);
      if (bentleyEpochRef.current !== session.epoch || selectedItwinRef.current !== selectedItwin) return;
      setImodels((current) => [...current, ...page.data.iModels]);
      setImodelNext(page.next);
    } catch (reason) {
      setImodelError(errorMessage(reason, "More iModels could not be loaded."));
    } finally {
      setBusy(false);
    }
  }

  async function handleNextRealityData(): Promise<void> {
    const session = bentleySession;
    if (!session || !selectedItwin || !realityNext) return;
    setBusy(true);
    setRealityError("");
    try {
      const page = await listRealityData(session, selectedItwin, realityNext);
      if (bentleyEpochRef.current !== session.epoch || selectedItwinRef.current !== selectedItwin) return;
      setRealityData((current) => [...current, ...page.data.realityData]);
      setRealityNext(page.next);
    } catch (reason) {
      setRealityError(errorMessage(reason, "More reality models could not be loaded."));
    } finally {
      setBusy(false);
    }
  }

  async function handleImodelSelect(model: Imodel): Promise<void> {
    if (!bentleySession) return;
    setOpeningModel(model.id);
    setBusy(true);
    setError("");
    try {
      const exportInfo = await getLatestCompletedExport(bentleySession, model.id);
      if (!exportInfo) throw new Error("No completed 3D visualization is available for this iModel yet.");
      onSelectModel(model.name, "imodel", resolveMeshLease(exportInfo.meshUrl));
      onClose();
    } catch (reason) {
      setError(errorMessage(reason, "The iModel could not be added."));
    } finally {
      setOpeningModel(undefined);
      setBusy(false);
    }
  }

  async function handleRealityDataSelect(item: RealityDataItem): Promise<void> {
    if (!bentleySession || !selectedItwin) return;
    setOpeningModel(item.id);
    setBusy(true);
    setError("");
    try {
      const lease = await getRealityDataLease(bentleySession, selectedItwin, item.id);
      onSelectModel(item.displayName, "realityData", lease);
      onClose();
    } catch (reason) {
      setError(errorMessage(reason, "The reality model could not be added."));
    } finally {
      setOpeningModel(undefined);
      setBusy(false);
    }
  }

  async function handleOpenEnv() {
    setOpeningEnv(true);
    setEnvStatus(undefined);
    try {
      const response = await fetch("/__open-env", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        created?: boolean;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "Could not open .env automatically.");
      }
      setEnvStatus({
        severity: "success",
        message: payload.created
          ? "Created .env from .env.example and opened it. Paste your VITE_BENTLEY_CLIENT_ID and save."
          : "Opened .env. Paste your VITE_BENTLEY_CLIENT_ID and save.",
      });
    } catch (reason) {
      setEnvStatus({
        severity: "error",
        message: `${errorMessage(reason, "Could not open .env automatically.")} Copy .env.example to .env in the project folder and add VITE_BENTLEY_CLIENT_ID.`,
      });
    } finally {
      setOpeningEnv(false);
    }
  }

  const normalizedItwinSearch = itwinSearch.toLocaleLowerCase();
  const normalizedAssetSearch = assetSearch.toLocaleLowerCase();
  const filteredItwins = itwins.filter((itwin) => itwin.displayName.toLocaleLowerCase().includes(normalizedItwinSearch));
  const filteredImodels = imodels.filter((model) => model.name.toLocaleLowerCase().includes(normalizedAssetSearch));
  const cesiumRealityData = realityData.filter(isCesiumRealityData);
  const filteredRealityData = cesiumRealityData.filter((item) => item.displayName.toLocaleLowerCase().includes(normalizedAssetSearch));
  const activeError = error || (assetTab === "imodel" ? imodelError : realityError);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" aria-labelledby="imodel-picker-dialog-title">
      <DialogTitle id="imodel-picker-dialog-title">Bentley Models</DialogTitle>
      <DialogContent>
        {activeError && <Alert severity="error" className="imodel-picker-alert">{activeError}</Alert>}
        <Box className="imodel-picker-body">
          {!config.VITE_BENTLEY_CLIENT_ID ? (
            <div className="imodel-picker-setup">
              <Alert severity="info">
                Bentley authentication is not configured yet. Register a free SPA app and set <code>VITE_BENTLEY_CLIENT_ID</code> in <code>.env</code>.
              </Alert>
              <ol className="imodel-picker-setup-steps">
                <li>
                  Open{" "}
                  <Link href="https://developer.bentley.com/my-apps" target="_blank" rel="noopener noreferrer">
                    Bentley Developer Portal (My Apps)
                  </Link>{" "}
                  and click <strong>Register New</strong> ({" "}
                  <Link href="https://developer.bentley.com/tutorials/register-and-modify-application/" target="_blank" rel="noopener noreferrer">
                    registration guide
                  </Link>
                  ).
                </li>
                <li>
                  Choose <strong>SPA</strong> as the application type, select the <code>itwin-platform</code> scope, and add the redirect URI{" "}
                  <code>{config.VITE_BENTLEY_REDIRECT_URI}</code>.
                </li>
                <li>
                  Copy the generated <strong>Client ID</strong>, click <strong>Open .env</strong> below, paste it into{" "}
                  <code>VITE_BENTLEY_CLIENT_ID=</code>, and save (Vite reloads automatically; restart the dev server if needed).
                </li>
              </ol>
              <div className="imodel-picker-setup-actions">
                <Button variant="contained" onClick={() => void handleOpenEnv()} disabled={openingEnv}>
                  {openingEnv ? "Opening .env…" : "Open .env"}
                </Button>
                <Button
                  variant="outlined"
                  component="a"
                  href="https://developer.bentley.com/my-apps"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Create App on Bentley Developer Portal
                </Button>
              </div>
              {envStatus && (
                <Alert severity={envStatus.severity} className="imodel-picker-setup-status">
                  {envStatus.message}
                </Alert>
              )}
            </div>
          ) : !bentleySession ? (
            <Button onClick={() => void handleBentleyConnect()} disabled={busy}>
              {busy ? "Connecting…" : "Sign in with Bentley"}
            </Button>
          ) : (
            <div className="imodel-picker-columns" data-picker-step={pickerStep}>
              <section className="imodel-picker-column imodel-picker-itwins" aria-labelledby="itwin-picker-title">
                <Typography id="itwin-picker-title" variant="h6" render={<h2 />}>iTwins</Typography>
                <TextField
                  label="Search iTwins"
                  type="search"
                  size="small"
                  fullWidth
                  value={itwinSearch}
                  onChange={(event) => setItwinSearch(event.target.value)}
                />
                <List dense className="imodel-picker-list" aria-label="Accessible iTwins">
                  {filteredItwins.map((itwin) => (
                    <ListItem key={itwin.id} disablePadding>
                      <ListItemButton
                        selected={selectedItwin === itwin.id}
                        aria-pressed={selectedItwin === itwin.id}
                        onClick={() => void handleItwinSelect(itwin.id)}
                        disabled={busy}
                      >
                        <ListItemText primary={itwin.displayName} slotProps={{ primary: { variant: "body-sm" } }} />
                      </ListItemButton>
                    </ListItem>
                  ))}
                  {filteredItwins.length === 0 && (
                    <li className="imodel-picker-empty">{itwinSearch ? "No matching iTwins." : "No accessible iTwins found."}</li>
                  )}
                </List>
                {itwinNext && <Button onClick={() => void handleNextItwins()} disabled={busy}>Load more iTwins</Button>}
              </section>
              <section className="imodel-picker-column imodel-picker-imodels" aria-labelledby="asset-picker-title">
                <Button className="imodel-picker-back" variant="text" size="small" onClick={() => setPickerStep("itwin")}>
                  Back to iTwins
                </Button>
                <Typography id="asset-picker-title" variant="h6" render={<h2 />}>
                  {assetTab === "imodel" ? "iModels" : "Reality Models"}
                </Typography>
                <Tabs
                  className="imodel-picker-tabs"
                  value={assetTab}
                  onChange={(_event, value: SelectedModelKind) => {
                    setAssetTab(value);
                    setError("");
                  }}
                  aria-label="Model type"
                >
                  <Tab value="imodel" label={selectedItwin ? `iModels (${imodels.length})` : "iModels"} />
                  <Tab value="realityData" label={selectedItwin ? `Reality Models (${cesiumRealityData.length})` : "Reality Models"} />
                </Tabs>
                <TextField
                  label={assetTab === "imodel" ? "Search iModels" : "Search reality models"}
                  type="search"
                  size="small"
                  fullWidth
                  disabled={!selectedItwin}
                  value={assetSearch}
                  onChange={(event) => setAssetSearch(event.target.value)}
                />
                {assetTab === "imodel" ? (
                  <>
                    <List dense className="imodel-picker-list" aria-label="iModels in selected iTwin" aria-busy={loadingImodels}>
                      {!selectedItwin && <li className="imodel-picker-empty">Choose an iTwin.</li>}
                      {loadingImodels && (
                        <li className="imodel-picker-status" role="status">
                          <CircularProgress size={18} />
                          Loading iModels
                        </li>
                      )}
                      {selectedItwin && !loadingImodels && !imodelError && filteredImodels.length === 0 && (
                        <li className="imodel-picker-empty">{assetSearch ? "No matching iModels." : "No iModels found for this iTwin."}</li>
                      )}
                      {filteredImodels.map((model) => (
                        <ListItem key={model.id} disablePadding>
                          <ListItemButton onClick={() => void handleImodelSelect(model)} disabled={busy}>
                            <ListItemText
                              primary={model.name}
                              secondary={`ID ${model.id}`}
                              slotProps={{ primary: { variant: "body-sm" }, secondary: { variant: "caption-sm" } }}
                            />
                            {openingModel === model.id && <CircularProgress size={18} aria-label="Opening model" />}
                          </ListItemButton>
                        </ListItem>
                      ))}
                    </List>
                    {imodelNext && <Button onClick={() => void handleNextImodels()} disabled={busy}>Load more iModels</Button>}
                  </>
                ) : (
                  <>
                    <List dense className="imodel-picker-list" aria-label="Reality models in selected iTwin" aria-busy={loadingReality}>
                      {!selectedItwin && <li className="imodel-picker-empty">Choose an iTwin.</li>}
                      {loadingReality && (
                        <li className="imodel-picker-status" role="status">
                          <CircularProgress size={18} />
                          Loading reality models
                        </li>
                      )}
                      {selectedItwin && !loadingReality && !realityError && filteredRealityData.length === 0 && (
                        <li className="imodel-picker-empty">
                          {assetSearch
                            ? "No matching reality models."
                            : realityData.length > 0
                              ? "No Cesium 3D Tiles reality models found for this iTwin."
                              : "No reality models found for this iTwin."}
                        </li>
                      )}
                      {filteredRealityData.map((item) => (
                        <ListItem key={item.id} disablePadding>
                          <ListItemButton onClick={() => void handleRealityDataSelect(item)} disabled={busy}>
                            <ListItemText
                              primary={item.displayName}
                              secondary={item.type}
                              slotProps={{ primary: { variant: "body-sm" }, secondary: { variant: "caption-sm" } }}
                            />
                            {openingModel === item.id && <CircularProgress size={18} aria-label="Opening model" />}
                          </ListItemButton>
                        </ListItem>
                      ))}
                    </List>
                    {realityNext && <Button onClick={() => void handleNextRealityData()} disabled={busy}>Load more reality models</Button>}
                  </>
                )}
              </section>
            </div>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        {bentleySession && (
          <Button variant="text" onClick={() => void handleBentleyDisconnect()} disabled={busy}>
            Sign out
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
