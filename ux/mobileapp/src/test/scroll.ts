import { userEvent } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';

const phone = { width: 390, height: 844 };

// Jest lays nothing out, so the scroll has to say how tall the list and the screen are.
export async function scrollToEnd(list: TestInstance, rows: number) {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const height = rows * 80;
  await user.scrollTo(list, { y: height - phone.height, contentSize: { width: phone.width, height }, layoutMeasurement: phone });
}
