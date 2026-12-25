# ERiDU v11 3D Observatory — Phase 2 Visual Craft Backlog (Queued After Science)

**Owner directives (2026-12-02 21:09 local):** Explicitly sequenced **AFTER** completing the current `N = 1` / `N = 2` scaling & Sebastian Loeschcke ablation science.

1. **Fix Submerged Riverboat Hulls ("Stumps Moving Like Boats"):**
   - Observed in live viewer capture: river barges/boats currently have their hulls submerged below the river surface `y`, leaving only two vertical wooden masts gliding along the water like floating stumps.
   - Fix boat hull vertical grounding, pitch/roll bobbing around the live wave height, and animated stern wakes.
2. **Resolution-Not-Presence Smooth LOD (`Street → District → Region`):**
   - Eliminate jarring pop-in/disappearance and rough/weird mid-zoom proxies.
   - Fade city-level detail **gradually and cohesively** (buildings, trees, roads, and street decor all transitioning together) into **clean, simplified boxy architectural silhouettes** that preserve the full visual footprint and skyline massing at lower triangle/draw cost. *What changes is resolution, never presence.*
3. **Slightly Specular Sunlit Roads:**
   - Reduce matte/chalky look on limestone cobblestone streets (`materials.ts` / `road-mesh.ts`) by adding subtle directional specular sheen and micro-stone glossiness so roads catch light softly like the water surface.
4. **3D Undulating Fluid Water Shader:**
   - Upgrade the river water plane to genuine **3D uneven vertex displacement** (multi-directional Gerstner/sine swells) paired with animated multi-octave fluid normal ripples, Fresnel sky reflection, sunlit caustic/specular glints, and animated shoreline foam.
