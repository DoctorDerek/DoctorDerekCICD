import ts from "typescript"
import {
  type XStateDiagnostic,
  type XStateSourceLocation,
  type XStateStateNode,
  type XStateTransitionKind,
} from "@/scripts/xstate-diff/xstateDiffModel"

export type PendingTransition = {
  sourceId: string
  targetDescriptors: (string | null)[]
  event: string
  kind: XStateTransitionKind
  guard?: string
  priority: number
  location: XStateSourceLocation
}

export type MachineExtractionContext = {
  diagnostics: XStateDiagnostic[]
  explicitStateIds: Map<string, string>
  filePath: string
  machineId: string
  nodes: XStateStateNode[]
  pendingTransitions: PendingTransition[]
  sourceFile: ts.SourceFile
}

export const compareText = (leftValue: string, rightValue: string) =>
  leftValue.localeCompare(rightValue, "en")

export const getSourceLocation = (
  sourceFile: ts.SourceFile,
  filePath: string,
  node: ts.Node,
): XStateSourceLocation => {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  )

  return { filePath, line: line + 1, column: character + 1 }
}

export const getPositionLocation = (
  sourceFile: ts.SourceFile,
  filePath: string,
  position: number,
): XStateSourceLocation => {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(position)

  return { filePath, line: line + 1, column: character + 1 }
}

export const addDiagnostic = (
  context: Pick<
    MachineExtractionContext,
    "diagnostics" | "filePath" | "sourceFile"
  >,
  node: ts.Node,
  code: string,
  message: string,
) => {
  context.diagnostics.push({
    code,
    message,
    location: getSourceLocation(context.sourceFile, context.filePath, node),
  })
}

export const getPropertyName = (propertyName: ts.PropertyName) => {
  if (
    ts.isIdentifier(propertyName) ||
    ts.isStringLiteral(propertyName) ||
    ts.isNumericLiteral(propertyName)
  )
    return propertyName.text

  return undefined
}

export const getPropertyAssignment = (
  objectLiteral: ts.ObjectLiteralExpression,
  propertyName: string,
) =>
  objectLiteral.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) &&
      getPropertyName(property.name) === propertyName,
  )

export const getStaticText = (
  expression: ts.Expression,
): string | undefined => {
  if (
    ts.isStringLiteral(expression) ||
    ts.isNoSubstitutionTemplateLiteral(expression) ||
    ts.isNumericLiteral(expression)
  )
    return expression.text

  return undefined
}

export const readStaticPropertyText = (
  objectLiteral: ts.ObjectLiteralExpression,
  propertyName: string,
) => {
  const property = getPropertyAssignment(objectLiteral, propertyName)
  return property
    ? getStaticText(unwrapExpression(property.initializer))
    : undefined
}

const isTransparentWrapper = (node: ts.Node) =>
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isParenthesizedExpression(node) ||
  ts.isTypeAssertionExpression(node) ||
  ts.isNonNullExpression(node)

export const unwrapExpression = (expression: ts.Expression): ts.Expression =>
  isTransparentWrapper(expression)
    ? unwrapExpression(expression.expression)
    : expression

const getPropertyOwnerName = (
  property: ts.PropertyAssignment | ts.MethodDeclaration,
): string | undefined => {
  if (!ts.isObjectLiteralExpression(property.parent)) return undefined
  const name = getPropertyName(property.name)
  const owner = getMachineSourceName(property.parent)
  if (!owner || !name) return undefined
  return name.includes(".")
    ? `${owner}[${JSON.stringify(name)}]`
    : `${owner}.${name}`
}

export const getMachineSourceName = (
  value: ts.Expression,
): string | undefined => {
  const parent = value.parent
  if (isTransparentWrapper(parent) && parent.expression === value)
    return getMachineSourceName(parent)
  if (ts.isVariableDeclaration(parent) && parent.initializer === value)
    return ts.isIdentifier(parent.name) ? parent.name.text : undefined
  if (ts.isExportAssignment(parent) && !parent.isExportEquals) return "default"
  if (ts.isPropertyAssignment(parent) && parent.initializer === value)
    return getPropertyOwnerName(parent)
  if (ts.isArrowFunction(parent) && parent.body === value)
    return getMachineSourceName(parent)
  if (!ts.isReturnStatement(parent)) return undefined

  const factory = ts.findAncestor(parent, ts.isFunctionLike)
  if (!factory) return undefined
  if (ts.isFunctionDeclaration(factory)) return factory.name?.text
  if (ts.isMethodDeclaration(factory)) return getPropertyOwnerName(factory)
  if (ts.isFunctionExpression(factory) || ts.isArrowFunction(factory))
    return factory.name?.text ?? getMachineSourceName(factory)
  return undefined
}

export const isMachineFactoryCall = (callExpression: ts.CallExpression) => {
  const calledExpression = unwrapExpression(callExpression.expression)

  return (
    (ts.isIdentifier(calledExpression) &&
      calledExpression.text === "createMachine") ||
    (ts.isPropertyAccessExpression(calledExpression) &&
      calledExpression.name.text === "createMachine")
  )
}

export const getStateNodeType = (
  stateConfiguration: ts.ObjectLiteralExpression,
) => {
  const explicitType = readStaticPropertyText(stateConfiguration, "type")

  if (explicitType === "parallel" || explicitType === "final")
    return explicitType

  const statesProperty = getPropertyAssignment(stateConfiguration, "states")
  return statesProperty &&
    ts.isObjectLiteralExpression(unwrapExpression(statesProperty.initializer))
    ? "compound"
    : "atomic"
}
