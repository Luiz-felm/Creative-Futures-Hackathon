import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Snackbar,
} from "@mui/material";
import { Icon } from "@stratakit/mui";
import { svgAdd } from "@stratakit/icons/add";
import { svgFitToView } from "@stratakit/icons/fit-to-view";
import { svgDelete } from "@stratakit/icons/delete";
import { Color, type Viewer } from "cesium";
import { ImodelPickerDialog, type SelectedModelKind } from "@/ui/ImodelPickerDialog";
import type { AccessLease } from "@/providers/bentley/accessLease";
import { loadBentleyTileset, type LoadedModel } from "@/viewer/bentleyTilesetLoader";
import { createViewer } from "@/viewer/createViewer";
import "@/app/styles.css";

type SceneModel = {
  id: string;
  name: string;
  kind: SelectedModelKind;
  status: "loading" | "ready" | "failed";
  error?: string;
};

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const renderedRef = useRef(new Map<string, LoadedModel>());
  const removedRef = useRef(new Set<string>());
  const [models, setModels] = useState<SceneModel[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!containerRef.current) return;
    let viewer: Viewer;
    try {
      viewer = createViewer({ container: containerRef.current });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The 3D viewer could not be initialized.");
      return;
    }
    viewerRef.current = viewer;
    viewer.scene.backgroundColor = Color.fromCssColorString("#111b24");
    viewer.scene.globe.baseColor = Color.fromCssColorString("#1e3442");
    viewer.scene.requestRender();
    const renderHandles = renderedRef.current;
    return () => {
      for (const handle of renderHandles.values()) handle.dispose();
      renderHandles.clear();
      if (!viewer.isDestroyed()) viewer.destroy();
      viewerRef.current = null;
    };
  }, []);

  function addModel(name: string, kind: SelectedModelKind, lease: AccessLease): void {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    const id = crypto.randomUUID();
    setModels((current) => [...current, { id, name, kind, status: "loading" }]);
    void loadBentleyTileset(viewer, lease).then((handle) => {
      if (removedRef.current.has(id) || viewer.isDestroyed()) {
        handle.dispose();
        return;
      }
      renderedRef.current.set(id, handle);
      setModels((current) => current.map((item) => (item.id === id ? { ...item, status: "ready" } : item)));
      handle.frame();
    }).catch((reason: unknown) => {
      if (removedRef.current.has(id)) return;
      const fallback = kind === "realityData" ? "The reality model could not be loaded." : "The iModel could not be loaded.";
      const message = reason instanceof Error ? reason.message : fallback;
      setModels((current) => current.map((item) => (item.id === id ? { ...item, status: "failed", error: message } : item)));
      setError(message);
    });
  }

  function removeModel(id: string): void {
    removedRef.current.add(id);
    const handle = renderedRef.current.get(id);
    if (handle) {
      handle.dispose();
      renderedRef.current.delete(id);
    }
    setModels((current) => current.filter((item) => item.id !== id));
  }

  return (
    <Box className="app-shell">
      <div className="cesium-host" aria-label="3D model viewer">
        <div className="cesium-canvas" ref={containerRef} />
        <Box className="viewer-actions" role="group" aria-label="Model actions">
          <Button variant="outlined" startIcon={<Icon href={svgAdd} />} onClick={() => setDialogOpen(true)}>
            Open Models
          </Button>
        </Box>
      </div>
      {models.length > 0 && (
        <section className="scene-models" aria-label="Scene models">
          <div className="scene-model-trigger">
            <IconButton label={`Scene models (${models.length})`} aria-controls="scene-model-list" size="small">
              <Icon href={svgFitToView} />
            </IconButton>
            <span aria-hidden="true">{models.length}</span>
          </div>
          <List id="scene-model-list" className="scene-model-list" dense disablePadding>
            {models.map((model) => (
              <ListItem key={model.id} className="scene-model-row" disableGutters>
                <ListItemText
                  className="scene-model-name"
                  primary={model.name}
                  slotProps={{ primary: { noWrap: true, title: model.name } }}
                  secondary={model.status === "ready" ? (model.kind === "realityData" ? "Reality Model" : "iModel") : (
                    <>
                      {model.status === "failed" ? (model.error ?? "Failed to load") : "Loading…"}
                      {model.status === "loading" && (
                        <LinearProgress className="scene-model-progress" color="secondary" aria-label={`${model.name} progress`} />
                      )}
                    </>
                  )}
                />
                <div className="scene-model-actions">
                  <IconButton
                    label={`Focus ${model.name}`}
                    size="small"
                    disabled={model.status !== "ready"}
                    onClick={() => renderedRef.current.get(model.id)?.frame()}
                  >
                    <Icon href={svgFitToView} />
                  </IconButton>
                  <IconButton label={`Remove ${model.name}`} size="small" onClick={() => removeModel(model.id)}>
                    <Icon href={svgDelete} />
                  </IconButton>
                </div>
              </ListItem>
            ))}
          </List>
        </section>
      )}
      <ImodelPickerDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSelectModel={addModel}
      />
      <Snackbar open={Boolean(error)} autoHideDuration={8000} onClose={() => setError("")}>
        <Alert severity="error" onClose={() => setError("")}>{error}</Alert>
      </Snackbar>
    </Box>
  );
}
