#!/bin/sh
# Verkleinert node_modules im Docker-Image (TensorFlow.js bringt viele Browser-Bundles mit,
# die auf dem Server nicht gebraucht werden). ~360 MB → ~90 MB.
set -e
ROOT="$(cd "${1:-node_modules}" && pwd)"
cd "$ROOT"
find . -name "*.map" -delete
find ./@tensorflow -path "*/dist/*" \( -name "*.min.js" -o -name "*.es2017.js" -o -name "*.fesm.js" -o -name "*esm*.js" \) -delete
rm -rf ./@tensorflow/*/src ./@tensorflow/*/scripts
for d in ./@tensorflow/*/dist; do find "$d" -mindepth 1 -maxdepth 1 -type d -exec rm -rf {} +; done
cd ./@vladmandic/face-api
rm -rf demo src types dist/face-api.esm* dist/face-api.js dist/face-api.node.js dist/face-api.node-gpu.js dist/tfjs.esm.js \
       model/age_* model/face_expression* model/face_recognition* model/face_landmark_68_model*
echo "node_modules verkleinert: $(du -sh "$ROOT" | cut -f1)"
