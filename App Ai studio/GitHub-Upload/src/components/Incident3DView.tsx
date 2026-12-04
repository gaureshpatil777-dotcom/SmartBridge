import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TimelineEvent } from '../types/forensic';

interface Incident3DViewProps {
  events: TimelineEvent[];
  selectedEventId: string | null;
  onSelectEvent: (event: TimelineEvent) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Incident3DView: React.FC<Incident3DViewProps> = ({
  events,
  selectedEventId,
  onSelectEvent,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const eventsRef = useRef(events);
  const onSelectRef = useRef(onSelectEvent);
  const selectedIdRef = useRef(selectedEventId);
  const cameraPresetFnRef = useRef<((preset: 'overview' | 'chronology' | 'top') => void) | null>(null);
  const spreadRef = useRef<number>(1);
  const applySpreadFnRef = useRef<((val: number) => void) | null>(null);
  const highlightFnRef = useRef<((selectedId: string | null) => void) | null>(null);

  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [spread, setSpread] = useState(1);
  const [cameraPreset, setCameraPreset] = useState<'overview' | 'chronology' | 'top'>('overview');

  eventsRef.current = events;
  onSelectRef.current = onSelectEvent;
  selectedIdRef.current = selectedEventId;

  const eventsSignature = events
    .map((e) => `${e.id}:${e.verified}:${e.originalEventTime}:${e.category}`)
    .join('|');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    setCameraPreset('overview');

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090f1e);
    scene.fog = new THREE.FogExp2(0x090f1e, 0.022);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 160);
    camera.position.set(11, 8.5, 14);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Warm key light + cool hemisphere fill + subtle back rim
    const hemiLight = new THREE.HemisphereLight(0x7cc4ff, 0x101828, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(10, 16, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 16;
    keyLight.shadow.camera.bottom = -16;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Forensic reconstruction floor & grid
    const floorGeo = new THREE.PlaneGeometry(60, 60);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b1222,
      roughness: 0.88,
      metalness: 0.15,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(36, 36, 0x2563eb, 0x1e293b);
    grid.position.y = 0.02;
    if (Array.isArray(grid.material)) {
      grid.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.45;
      });
    } else {
      grid.material.transparent = true;
      grid.material.opacity = 0.45;
    }
    scene.add(grid);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 5;
    controls.maxDistance = 36;
    controls.target.set(0, 1.1, 0);

    // Build procedural composite 3-part node beacons for each timeline event
    const sorted = [...eventsRef.current].sort((a, b) =>
      a.originalEventTime.localeCompare(b.originalEventTime),
    );
    const nodeGroups: THREE.Group[] = [];
    const clickableMeshes: THREE.Mesh[] = [];
    const disposableGeos: THREE.BufferGeometry[] = [floorGeo];
    const disposableMats: THREE.Material[] = [floorMat];

    const baseGeo = new THREE.CylinderGeometry(0.68, 0.78, 0.22, 24);
    const collarGeo = new THREE.TorusGeometry(0.55, 0.065, 12, 32);
    const pylonGeo = new THREE.OctahedronGeometry(0.42, 0);
    const shadowDiscGeo = new THREE.CircleGeometry(0.95, 24);
    disposableGeos.push(baseGeo, collarGeo, pylonGeo, shadowDiscGeo);

    const shadowDiscMat = new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    disposableMats.push(shadowDiscMat);

    const count = Math.max(sorted.length, 1);
    const railPoints: THREE.Vector3[] = [];

    sorted.forEach((ev, idx) => {
      const group = new THREE.Group();
      const tNorm = count === 1 ? 0 : idx / (count - 1) - 0.5;
      const baseX = tNorm * Math.min(18, Math.max(8, count * 2.4));
      const laneOffset = ev.verified ? -1.4 : 1.6;
      const baseZ = laneOffset + Math.sin(idx * 1.4) * 1.2;

      group.userData = {
        eventId: ev.id,
        baseX,
        baseZ,
      };
      group.position.set(baseX * spreadRef.current, 0, baseZ);

      const accentHex = ev.verified
        ? 0x10b981
        : ev.category === 'AI Observation'
        ? 0x7c3aed
        : ev.category === 'Audio'
        ? 0x06b6d4
        : 0xf59e0b;

      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.72,
        roughness: 0.28,
      });
      const collarMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        emissive: accentHex,
        emissiveIntensity: ev.id === selectedIdRef.current ? 1.4 : 0.45,
        metalness: 0.3,
        roughness: 0.4,
      });
      const pylonMat = new THREE.MeshPhysicalMaterial({
        color: accentHex,
        metalness: 0.15,
        roughness: 0.15,
        clearcoat: 1.0,
        emissive: accentHex,
        emissiveIntensity: ev.id === selectedIdRef.current ? 0.65 : 0.2,
      });
      disposableMats.push(baseMat, collarMat, pylonMat);

      const shadowDisc = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.03;
      group.add(shadowDisc);

      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.y = 0.11;
      baseMesh.castShadow = !isSoftwareGl;
      baseMesh.receiveShadow = true;
      baseMesh.layers.enable(1);
      baseMesh.userData.eventId = ev.id;
      group.add(baseMesh);

      const collarMesh = new THREE.Mesh(collarGeo, collarMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.position.y = 0.27;
      collarMesh.layers.enable(1);
      collarMesh.userData.eventId = ev.id;
      group.add(collarMesh);

      const pylonMesh = new THREE.Mesh(pylonGeo, pylonMat);
      pylonMesh.position.y = 1.05;
      pylonMesh.castShadow = !isSoftwareGl;
      pylonMesh.layers.enable(1);
      pylonMesh.userData.eventId = ev.id;
      group.add(pylonMesh);

      clickableMeshes.push(baseMesh, collarMesh, pylonMesh);
      scene.add(group);
      nodeGroups.push(group);
      railPoints.push(new THREE.Vector3(group.position.x, 0.27, group.position.z));
    });

    // Connecting chronological tube spline
    let splineMesh: THREE.Mesh | null = null;
    if (railPoints.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(railPoints);
      const tubeGeo = new THREE.TubeGeometry(curve, 48, 0.045, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.6,
      });
      splineMesh = new THREE.Mesh(tubeGeo, tubeMat);
      disposableGeos.push(tubeGeo);
      disposableMats.push(tubeMat);
      scene.add(splineMesh);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Coalesced on-demand rendering loop with software-WebGL pacing
    let rafId = 0;
    let timeoutId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const targetCamPos = new THREE.Vector3().copy(camera.position);
    const targetCtrlPos = new THREE.Vector3().copy(controls.target);
    let camTransitioning = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            timeoutId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            timeoutId = window.setTimeout(cb, 80);
          }
        };
        timeoutId = window.setTimeout(poll, 5);
      } else {
        timeoutId = window.setTimeout(cb, 80);
      }
    }

    let lastFrameTime = performance.now();
    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame((now) => {
        if (disposed) return;
        const delta = Math.min((now - lastFrameTime) / 1000, 0.1);
        lastFrameTime = now;
        renderDirty = false;

        if (camTransitioning) {
          const alpha = 1 - Math.exp(-6.5 * delta);
          camera.position.lerp(targetCamPos, alpha);
          controls.target.lerp(targetCtrlPos, alpha);
          if (
            camera.position.distanceToSquared(targetCamPos) < 0.002 &&
            controls.target.distanceToSquared(targetCtrlPos) < 0.002
          ) {
            camera.position.copy(targetCamPos);
            controls.target.copy(targetCtrlPos);
            camTransitioning = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlsStart = () => {
      camTransitioning = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    cameraPresetFnRef.current = (preset) => {
      if (preset === 'overview') {
        targetCamPos.set(11, 8.5, 14);
        targetCtrlPos.set(0, 1.1, 0);
      } else if (preset === 'chronology') {
        targetCamPos.set(0, 4.5, 15.5);
        targetCtrlPos.set(0, 0.9, 0);
      } else {
        targetCamPos.set(0.01, 18.5, 0.01);
        targetCtrlPos.set(0, 0, 0);
      }
      camTransitioning = true;
      requestRender();
    };

    applySpreadFnRef.current = (nextSpread) => {
      spreadRef.current = nextSpread;
      const updatedPts: THREE.Vector3[] = [];
      nodeGroups.forEach((grp) => {
        const bx = Number(grp.userData.baseX || 0);
        const bz = Number(grp.userData.baseZ || 0);
        grp.position.set(bx * nextSpread, 0, bz);
        updatedPts.push(new THREE.Vector3(grp.position.x, 0.27, grp.position.z));
      });
      if (splineMesh && updatedPts.length >= 2) {
        splineMesh.geometry.dispose();
        splineMesh.geometry = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(updatedPts),
          48,
          0.045,
          8,
          false,
        );
      }
      requestRender();
    };

    highlightFnRef.current = (activeId) => {
      nodeGroups.forEach((grp) => {
        const isSel = grp.userData.eventId === activeId;
        grp.children.forEach((child) => {
          if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
            if (child.geometry === collarGeo) {
              child.material.emissiveIntensity = isSel ? 1.4 : 0.45;
            } else if (child.geometry === pylonGeo) {
              child.material.emissiveIntensity = isSel ? 0.65 : 0.2;
            }
          }
        });
      });
      requestRender();
    };

    // Layer-1 Raycasting for node inspection (ignore drags from OrbitControls)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: MouseEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerClick = (e: MouseEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.eventId as string | undefined;
        const found = eventsRef.current.find((ev) => ev.id === id);
        if (found) {
          onSelectRef.current(found);
          _vec3A.copy(hits[0].object.parent?.position || _vec3B);
          targetCtrlPos.set(_vec3A.x, 1.0, _vec3A.z);
          camTransitioning = true;
          requestRender();
        }
      }
    };

    let lastHover = 0;
    const onPointerMove = (e: MouseEvent) => {
      const now = performance.now();
      if (now - lastHover < 60) return;
      lastHover = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('click', onPointerClick);
    renderer.domElement.addEventListener('mousemove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 360);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    // Initial render
    requestRender();

    return () => {
      disposed = true;
      highlightFnRef.current = null;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('click', onPointerClick);
      renderer.domElement.removeEventListener('mousemove', onPointerMove);
      controls.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      envTarget.dispose();
      renderer.dispose();
    };
  }, [eventsSignature]);

  useEffect(() => {
    highlightFnRef.current?.(selectedEventId);
  }, [selectedEventId]);

  const handlePreset = (p: 'overview' | 'chronology' | 'top') => {
    setCameraPreset(p);
    cameraPresetFnRef.current?.(p);
  };

  const handleSpread = (val: number) => {
    setSpread(val);
    applySpreadFnRef.current?.(val);
  };

  return (
    <div className="relative w-full h-[520px] rounded-xl overflow-hidden border border-slate-200 dark:border-outline-variant bg-[#090f1e]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal Top-Left Legend Badge */}
      <div className="absolute top-3 left-3 px-3 py-2 rounded-lg bg-[#0c1323]/90 border border-outline-variant/60 text-xs text-on-surface pointer-events-none">
        <div className="font-bold text-[11px] tracking-wide uppercase text-forensic-cyan">
          3D Evidence Relationship &amp; Time Track
        </div>
        <div className="flex items-center gap-3 mt-1 text-[11px] text-on-surface-variant">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-status-verified" /> Verified
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-ai-violet" /> AI Obs
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-forensic-cyan" /> Audio
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-status-pending" /> Unverified
          </span>
        </div>
      </div>

      {events.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="px-4 py-2.5 rounded-lg bg-[#0c1323]/90 border border-outline-variant/60 text-xs text-on-surface-variant">
            No timeline events match the active case or filters.
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock (no backdrop-blur over WebGL) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="px-3 py-1 rounded-t-lg bg-[#141b2c]/95 border border-b-0 border-outline-variant/60 text-[11px] font-semibold text-on-surface-variant hover:text-white flex items-center gap-1"
        >
          <span className="material-symbols-outlined text-[15px]">
            {dockCollapsed ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}
          </span>
          {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
        </button>

        {!dockCollapsed && (
          <div className="px-4 py-2.5 rounded-xl bg-[#141b2c]/95 border border-outline-variant/70 shadow-2xl flex flex-wrap items-center gap-4 text-xs text-on-surface">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-on-surface-variant font-medium">View:</span>
              {(['overview', 'chronology', 'top'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handlePreset(preset)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors ${
                    cameraPreset === preset
                      ? 'bg-electric-blue text-white'
                      : 'bg-surface-container-high text-on-surface-variant hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="h-4 w-px bg-outline-variant/50 hidden sm:block" />

            <label className="flex items-center gap-2 text-[11px] text-on-surface-variant">
              <span>Axis Spread</span>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={spread}
                onChange={(e) => handleSpread(Number(e.target.value))}
                className="w-24 accent-electric-blue"
              />
              <span className="font-mono tabular-nums text-white w-8">{spread.toFixed(1)}x</span>
            </label>

            <span className="text-[11px] text-outline hidden md:inline">
              Click any beacon to inspect provenance
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
