import * as THREE from 'three';

/**
 * Curated BMW M4 G82 Competition factory & Individual finishes.
 * Default Sapphire Black uses deep liquid metallic clearcoat calibration:
 * metalness 0.85, roughness 0.20, clearcoat 1.0, clearcoatRoughness 0.06, envMapIntensity 1.15.
 */
export const PAINT_FINISHES = [
  {
    id: 'sapphire-black',
    name: 'Sapphire Black',
    shortName: 'Sapphire Black',
    color: '#151920',
    metalness: 0.85,
    roughness: 0.20,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.15,
    swatch: 'radial-gradient(circle at 32% 28%, #475266 0%, #171c24 46%, #07090d 100%)',
  },
  {
    id: 'isle-of-man-green',
    name: 'Isle of Man Green',
    shortName: 'Isle of Man Green',
    color: '#0e6346',
    metalness: 0.85,
    roughness: 0.19,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.18,
    swatch: 'radial-gradient(circle at 32% 28%, #3fb588 0%, #0e5c41 48%, #042218 100%)',
  },
  {
    id: 'frozen-portimao-blue',
    name: 'Frozen Portimao Blue',
    shortName: 'Frozen Portimao Blue',
    color: '#255aa3',
    metalness: 0.85,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.19,
    envMapIntensity: 1.15,
    swatch: 'radial-gradient(circle at 34% 30%, #6b9ce0 0%, #245294 52%, #0d2040 100%)',
  },
];

export const DEFAULT_FINISH_ID = PAINT_FINISHES[0].id;

export function getPaintFinish(id) {
  return PAINT_FINISHES.find((finish) => finish.id === id) || PAINT_FINISHES[0];
}

export function createBodyPaintMaterial(finish = PAINT_FINISHES[0]) {
  return new THREE.MeshPhysicalMaterial({
    name: 'm4_body_paint',
    color: new THREE.Color(finish.color),
    metalness: finish.metalness,
    roughness: finish.roughness,
    clearcoat: finish.clearcoat,
    clearcoatRoughness: finish.clearcoatRoughness,
    reflectivity: 1.0,
    ior: 1.5,
    envMapIntensity: finish.envMapIntensity,
  });
}

function setPhysical(material, props) {
  if (props.color !== undefined && material.color) material.color.set(props.color);
  if (props.metalness !== undefined && 'metalness' in material) material.metalness = props.metalness;
  if (props.roughness !== undefined && 'roughness' in material) material.roughness = props.roughness;
  if (props.clearcoat !== undefined && 'clearcoat' in material) material.clearcoat = props.clearcoat;
  if (props.clearcoatRoughness !== undefined && 'clearcoatRoughness' in material) {
    material.clearcoatRoughness = props.clearcoatRoughness;
  }
  if (props.envMapIntensity !== undefined && 'envMapIntensity' in material) {
    material.envMapIntensity = props.envMapIntensity;
  }
  material.needsUpdate = true;
}

/**
 * Applies the calibrated clearcoat paint and separates matte trim, carbon aero,
 * rubber tires, forged wheels, brushed rotors, and satin M brake calipers.
 */
export function tuneCarMaterials(model, bodyPaint) {
  const replaced = new Set();
  const visited = new Set();
  const emitters = {
    front: [],
    rear: [],
  };

  model.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const material = node.material;
    const name = material.name || '';

    if (/paint/i.test(name)) {
      if (material !== bodyPaint) replaced.add(material);
      node.material = bodyPaint;
      return;
    }

    if (visited.has(material)) return;
    visited.add(material);

    // Front headlamp DRL emitters
    if (name === 'emit') {
      material.color.set('#0e141c');
      material.emissive.set('#d4ecff');
      material.emissiveIntensity = 9.0;
      material.transparent = false;
      material.opacity = 1;
      material.roughness = 0.25;
      material.metalness = 0.0;
      material.needsUpdate = true;
      emitters.front.push({ material, baseIntensity: 9.0, flareMultiplier: 2.15 });
      return;
    }

    // Rear taillight lenses & lower center F1 rain light
    if (name === 'red_glass' || name === 'wmit_red') {
      material.emissive.set('#ff121a');
      const baseIntensity = name === 'wmit_red' ? 3.2 : 2.6;
      material.emissiveIntensity = baseIntensity;
      if (name === 'red_glass') {
        setPhysical(material, { roughness: 0.08, clearcoat: 0.9, clearcoatRoughness: 0.08, envMapIntensity: 0.9 });
      }
      emitters.rear.push({ material, baseIntensity, flareMultiplier: 2.45 });
      return;
    }

    // Tire rubber (sidewall & tread)
    if (name === 'sidetyre') {
      setPhysical(material, {
        color: '#131417',
        metalness: 0.02,
        roughness: 0.84,
        clearcoat: 0.0,
        envMapIntensity: 0.35,
      });
      return;
    }

    // Forged 826M alloy wheels (barrel & spokes) — satin jet gunmetal
    if (name === 'main') {
      setPhysical(material, {
        color: '#1d2026',
        metalness: 0.72,
        roughness: 0.34,
        clearcoat: 0.15,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.88,
      });
      return;
    }

    // Wheel center caps & lug hardware
    if (name === 'Material.001' || name === 'metalblack') {
      setPhysical(material, {
        color: name === 'metalblack' ? '#252930' : '#121418',
        metalness: 0.78,
        roughness: 0.30,
        clearcoat: 0.2,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.85,
      });
      return;
    }

    // Brake rotors (brushed steel)
    if (name === 'disk.001') {
      setPhysical(material, {
        color: '#6e747d',
        metalness: 0.88,
        roughness: 0.30,
        clearcoat: 0.0,
        envMapIntensity: 0.82,
      });
      return;
    }

    // M Compound brake calipers — restrained satin crimson with higher roughness than paint
    if (name === 'Material.002') {
      setPhysical(material, {
        color: '#8f1a20',
        metalness: 0.20,
        roughness: 0.42,
        clearcoat: 0.25,
        clearcoatRoughness: 0.32,
        envMapIntensity: 0.65,
      });
      return;
    }

    // Quad exhaust tips (dark satin chrome)
    if (name === 'Material.004') {
      setPhysical(material, {
        color: '#2e333b',
        metalness: 0.88,
        roughness: 0.28,
        envMapIntensity: 0.95,
      });
      return;
    }

    // Woven carbon trim (preserve embedded weave texture, remove mirror-zero roughness)
    if (/carbon/i.test(name)) {
      setPhysical(material, {
        metalness: 0.14,
        roughness: 0.44,
        clearcoat: 0.28,
        clearcoatRoughness: 0.30,
        envMapIntensity: 0.62,
      });
      return;
    }

    // Front splitter, side skirts, rear diffuser, kidney grille surround (satin matte aero)
    if (name === 'bBMW_M4CompetitionG82TNR0_2021Base_Material1.001') {
      setPhysical(material, {
        color: '#15171b',
        metalness: 0.12,
        roughness: 0.58,
        clearcoat: 0.0,
        envMapIntensity: 0.52,
      });
      return;
    }

    // Rear wing supports & matte lower trim / wheel liners
    if (name === 'dark' || name === 'bBMW_M4CompetitionG82TNR0_2021Base_Material1') {
      setPhysical(material, {
        color: '#101215',
        metalness: 0.14,
        roughness: 0.66,
        clearcoat: 0.0,
        envMapIntensity: 0.44,
      });
      return;
    }

    // Mesh intake grilles
    if (/grille/i.test(name)) {
      setPhysical(material, {
        color: '#121418',
        metalness: 0.18,
        roughness: 0.62,
        envMapIntensity: 0.42,
      });
      return;
    }

    // Smoked automotive glazing
    if (name === 'glasswindshiled' || name === 'glass') {
      setPhysical(material, {
        metalness: 0.08,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.15,
      });
      return;
    }

    // Textured trim / interior / engine bay (clamp zero-roughness export artifacts)
    if (/Coloured_Material|Interior|Engine|Badge|LightA/i.test(name)) {
      if (typeof material.roughness === 'number' && material.roughness < 0.25) {
        material.roughness = /LightA/i.test(name) ? 0.35 : 0.48;
      }
      if (typeof material.metalness === 'number' && material.metalness > 0.35 && !/Badge|LightA/i.test(name)) {
        material.metalness = 0.15;
      }
      if ('envMapIntensity' in material) {
        material.envMapIntensity = /Badge|LightA/i.test(name) ? 0.85 : 0.50;
      }
      material.needsUpdate = true;
    }
  });

  for (const material of replaced) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) value.dispose();
    }
    material.dispose();
  }

  return emitters;
}
