/**
 * src/utils/levenshtein.ts
 * Bounded Levenshtein Distance Algorithm with O(1) Memory & Early Row Breakout
 */

export function getBoundedLevenshtein(str1: string, str2: string, maxThreshold: number = 2): number {
  const len1 = str1.length;
  const len2 = str2.length;

  // Quick optimization: If the absolute length difference exceeds our threshold,
  // it's mathematically impossible to be a close match. Exit instantly.
  if (Math.abs(len1 - len2) > maxThreshold) {
    return maxThreshold + 1;
  }

  // Optimize space complexity from an O(n*m) full grid to just two rows: O(min(n,m))
  let prevRow = new Int32Array(len2 + 1);
  let currRow = new Int32Array(len2 + 1);

  // Initialize the first row
  for (let j = 0; j <= len2; j++) {
    prevRow[j] = j;
  }

  // Iterate through the rows of the implicit edit matrix
  for (let i = 1; i <= len1; i++) {
    currRow[0] = i;
    let rowMinElement = currRow[0]; // Track the lowest edit value found in this row

    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      
      currRow[j] = Math.min(
        currRow[j - 1] + 1,      // Insertion
        prevRow[j] + 1,          // Deletion
        prevRow[j - 1] + cost    // Substitution
      );

      if (currRow[j] < rowMinElement) {
        rowMinElement = currRow[j];
      }
    }

    // CRITICAL SECURITY BREAKOUT: If the minimum edit cost across this entire row 
    // already exceeds our target threshold (2), any further calculations down this branch
    // will only increase or maintain that cost. Break out early to save CPU!
    if (rowMinElement > maxThreshold) {
      return maxThreshold + 1;
    }

    // Swap row buffers for the next cycle
    const temp = prevRow;
    prevRow = currRow;
    currRow = temp;
  }

  return prevRow[len2];
}