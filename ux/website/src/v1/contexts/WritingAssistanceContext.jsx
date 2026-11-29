import React, { createContext, useContext } from 'react';
import { generateWritingAssistance } from '../utils/model-manager/adapters/server';

// Defaults to the real implementation so no Provider needs to be mounted in production —
// only tests need to wrap with a Provider to inject a mock.
const WritingAssistanceContext = createContext(generateWritingAssistance);

export const WritingAssistanceProvider = ({ value = generateWritingAssistance, children }) => (
  <WritingAssistanceContext.Provider value={value}>
    {children}
  </WritingAssistanceContext.Provider>
);

export const useWritingAssistance = () => useContext(WritingAssistanceContext);

export default WritingAssistanceContext;
