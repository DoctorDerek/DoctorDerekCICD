import assert from "node:assert/strict"
import preview from "doctorderek-cicd/playwright"
import run from "doctorderek-cicd/shared-preview"

assert.equal(typeof preview, "function")
assert.equal(typeof run, "function")
